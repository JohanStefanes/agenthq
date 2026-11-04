import assert from "node:assert/strict";
import { test } from "node:test";
import { changedPrefs, gardenName, likelyParent, movedOrder, NO_PREFS, openGarden, pulseOf, repoFromGitConfig, toGardens, toNewGarden } from "./gardens.ts";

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

test("toGardens follows the owner's prefs, and home stays first", () => {
  const [a, b, c] = ["a", "b", "c"].map((slug) => ({ slug, human_key: `/${slug}` }));
  const prefs = { names: { b: "Bee" }, hidden: ["c", "home"], order: ["c", "b", "home"] };
  const out = toGardens([a, b, c, home], home, prefs);
  assert.deepEqual(out.map((g) => g.slug), ["home", "c", "b", "a"]); // a has no place yet, so it comes last
  assert.equal(out[2].name, "Bee");
  assert.deepEqual(out.map((g) => g.hidden), [false, true, false, false]); // home can't be hidden, even by old prefs
  assert.equal(toGardens([{ slug: "constructor", human_key: "/x/constructor" }], home)[1].name, "constructor");
});

test("changedPrefs", () => {
  const known = ["home", "a", "b"];
  const change = (c: Parameters<typeof changedPrefs>[1], prefs = NO_PREFS) => changedPrefs(prefs, c, known, "home");
  assert.deepEqual(change({ slug: "a", name: "  Nice " }), { ...NO_PREFS, names: { a: "Nice" } });
  assert.deepEqual(change({ slug: "a", name: "" }, { ...NO_PREFS, names: { a: "Nice" } }), NO_PREFS);
  assert.deepEqual(change({ slug: "a", hidden: true }), { ...NO_PREFS, hidden: ["a"] });
  assert.deepEqual(change({ slug: "a", hidden: false }, { ...NO_PREFS, hidden: ["a", "b"] }), { ...NO_PREFS, hidden: ["b"] });
  assert.deepEqual(change({ order: ["b", "a"] }), { ...NO_PREFS, order: ["b", "a"] });
  for (const bad of [{ slug: "nope", name: "x" }, { name: "x" }, { slug: "a", name: "x".repeat(41) }, { slug: "a", name: "a\nb" }, { slug: "a", name: 5 }, { slug: "a" }, { slug: "a", hidden: "yes" }, { slug: "home", hidden: true }, { order: "a" }, { order: ["nope"] }, { order: ["a", "a"] }, { order: [{}] }])
    assert.equal(typeof change(bad), "string", JSON.stringify(bad));
});

test("movedOrder only swaps visible neighbours", () => {
  const g = (slug: string, flags = {}) => ({ slug, name: slug, home: false, hidden: false, ...flags });
  const gardens = [g("home", { home: true }), g("a"), g("x", { hidden: true }), g("b"), g("c")];
  assert.deepEqual(movedOrder(gardens, "b", -1), ["b", "a", "c", "x"]);
  assert.deepEqual(movedOrder(gardens, "a", 1), ["b", "a", "c", "x"]); // past the hidden one
  assert.deepEqual(movedOrder(gardens, "a", -1), ["a", "b", "c", "x"]); // already first, and never above home
  assert.deepEqual(movedOrder(gardens, "c", 1), ["a", "b", "c", "x"]);
});

test("pulseOf", () => {
  const now = Date.parse("2026-11-04T12:00:00Z");
  const agents = [
    { name: "Busy", last_active_ts: "2026-11-04T11:55:00Z" },
    { name: "Gone", last_active_ts: "2026-11-04T08:00:00Z" },
  ];
  const ask = { sender: "Busy", subject: "please approve", excerpt: "", created_ts: "2026-11-04T11:50:00Z" };
  assert.deepEqual(pulseOf(agents, [ask], now), { active: 1, asks: 1, last: "2026-11-04T11:55:00Z" });
  assert.deepEqual(pulseOf(agents, [], now), { active: 1, asks: 0, last: "2026-11-04T11:55:00Z" });
  assert.deepEqual(pulseOf([], [], now), { active: 0, asks: 0, last: null });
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
