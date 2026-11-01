import assert from "node:assert/strict";
import { test } from "node:test";
import { champ, feeling, hat, season, weather } from "./mood.ts";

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

test("season", () => {
  assert.equal(season(new Date(2026, 9, 31)).decor[0], "🎃");
  assert.equal(season(new Date(2026, 9, 1)).decor[0], "🍂");
  assert.equal(season(new Date(2026, 11, 24)).snow, true);
  assert.equal(season(new Date(2027, 0, 5)).snow, true);
  assert.equal(season(new Date(2026, 3, 1)).decor[0], "🌸");
  assert.equal(season(new Date(2026, 6, 1)).snow, false);
});

test("feeling", () => {
  const now = Date.parse("2026-11-01T12:00:00Z");
  const a = (doing: string, extra = {}) => ({ asks: null, activity: "building", doing, lastActive: "2026-11-01T11:55:00Z", ...extra });
  assert.equal(feeling(a("CI failing on #12"), now), "sad");
  assert.equal(feeling(a("all good", { asks: "your call" }), now), "sad");
  assert.equal(feeling(a("#12 merged"), now), "happy");
  assert.equal(feeling(a("working", { activity: "resting", lastActive: "2026-11-01T10:30:00Z" }), now), "sleepy");
  assert.equal(feeling(a("adding the login form"), now), "ok");
});
