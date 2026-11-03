import assert from "node:assert/strict";
import { test } from "node:test";
import { gardenName, likelyParent, openGarden, repoFromGitConfig, toGardens, toNewGarden } from "./gardens.ts";

const home = { slug: "home", human_key: "/dev/home-repo" };
const other = { slug: "other", human_key: "/dev/Other/" };
const list = async () => [home, other];
const never = async () => {
  throw new Error("read the project list without the password");
};

test("gardenName", () => {
  assert.equal(gardenName("/dev/Other/"), "Other");
  assert.equal(gardenName("plain"), "plain");
});

test("toGardens puts home first", () => {
  const b = { slug: "b", human_key: "/b" };
  const a = { slug: "a", human_key: "/a" };
  assert.deepEqual(toGardens([b, home, a], home).map((g) => [g.slug, g.home]), [["home", true], ["a", false], ["b", false]]);
});

test("openGarden", async () => {
  assert.equal(await openGarden(null, home, false, never), home);
  assert.equal(await openGarden("home", home, false, never), home);
  assert.equal(await openGarden("other", home, false, never), 401); // private without the password
  assert.equal(await openGarden("nope", home, false, never), 401); // and it doesn't reveal which gardens exist
  assert.equal(await openGarden("other", home, true, list), other);
  assert.equal(await openGarden("nope", home, true, list), 404);
});

test("toNewGarden", () => {
  assert.deepEqual(toNewGarden(" /dev/x/ ", ""), { path: "/dev/x", repo: null });
  assert.deepEqual(toNewGarden("/dev/my repo", "me/x"), { path: "/dev/my repo", repo: "me/x" });
  for (const bad of ["dev/x", "", "/", "/dev/../etc", "/dev/\nx", "/dev//x", "/dev/./x", 5, undefined, "/" + "x".repeat(500)]) assert.equal(typeof toNewGarden(bad, ""), "string", String(bad));
  for (const bad of ["x", "a/b/c", "../..", "a/b,c=d/e", 5]) assert.equal(typeof toNewGarden("/dev/x", bad), "string", String(bad));
});

test("repoFromGitConfig", () => {
  const config = (url: string) => `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n[branch "main"]\n\tremote = origin\n`;
  for (const url of ["git@github.com:me/x.git", "https://github.com/me/x", "https://github.com/me/x/", "ssh://git@github.com/me/x.git"]) assert.equal(repoFromGitConfig(config(url)), "me/x", url);
  for (const url of ["https://notgithub.com/me/x", "https://evil.com/github.com/me/x", "https://gitlab.com/me/x"]) assert.equal(repoFromGitConfig(config(url)), null, url);
  assert.equal(repoFromGitConfig('[remote "fork"]\n\turl = git@github.com:me/x.git\n'), null); // only origin
});

test("likelyParent", () => {
  assert.equal(likelyParent([{ slug: "a", human_key: "/dev/old/a", created_at: "2026-01-01" }, { slug: "b", human_key: "/dev/new/b", created_at: "2026-02-01" }]), "/dev/new");
  assert.equal(likelyParent([]), "");
});
