import assert from "node:assert/strict";
import { test } from "node:test";
import { activity } from "./activity.ts";

test("activity", () => {
  assert.equal(activity("PR #55 (#51 base look) ready for review, head 09c76b2"), "waiting");
  assert.equal(activity("#55 new head 938be35: guess badge contrast fixed"), "fixing");
  assert.equal(activity("#57 merged (main 2490996); please put main back"), "shipping");
  assert.equal(activity("#56 browser checks completed at 09c76b2"), "reviewing");
  assert.equal(activity("Plan after 10:00 demo: draft task list for Sat"), "planning");
  assert.equal(activity("Visual pass 2/3: interview view"), "building");
  // subject has no keyword, so the excerpt decides
  assert.equal(activity("#56 new head 6ef7f15", "found a regression in the debrief"), "fixing");
  assert.equal(activity("hello", "", "something unclear"), "building");
});
