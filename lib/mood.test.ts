import assert from "node:assert/strict";
import { test } from "node:test";
import { champ, hat, weather } from "./mood.ts";

const agent = (name: string, activity: string, level = 1, asks: string | null = null) => ({
  name,
  active: !["resting", "retired"].includes(activity),
  activity,
  asks,
  level,
});

test("weather", () => {
  assert.equal(weather([agent("A", "building")], 60_000), "rainbow");
  assert.equal(weather([agent("A", "building", 1, "your call")]), "rain");
  assert.equal(weather([agent("A", "waiting"), agent("B", "building")]), "rain");
  assert.equal(weather([agent("A", "waiting"), agent("B", "building"), agent("C", "fixing"), agent("D", "reviewing")]), "sun");
  assert.equal(weather([agent("A", "building"), agent("B", "resting"), agent("C", "retired")]), "sun");
  assert.equal(weather([agent("A", "building"), agent("B", "resting"), agent("C", "resting")]), "clouds");
  assert.equal(weather([]), "clouds");
});

test("hat", () => {
  assert.equal(hat(1), null);
  assert.equal(hat(3), "🧢");
  assert.equal(hat(6), "🎓");
  assert.equal(hat(12), "🎩");
});

test("champ", () => {
  assert.equal(champ([agent("A", "building", 4), agent("B", "building", 7)]), "B");
  assert.equal(champ([agent("A", "building", 4), agent("B", "building", 4)]), null); // tie
  assert.equal(champ([agent("A", "building", 1)]), null); // nobody has spoken yet
  assert.equal(champ([]), null);
});
