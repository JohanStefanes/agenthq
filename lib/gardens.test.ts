import assert from "node:assert/strict";
import { test } from "node:test";
import { gardenName, openGarden, toGardens } from "./gardens.ts";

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
