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
  assert.equal(activity("Running e2e tests on the debrief"), "testing");
  assert.equal(activity("Investigating why the graph is slow"), "research");
  assert.equal(activity("Update the README"), "docs");
  assert.equal(activity("Deployed to production"), "deploying");
  assert.equal(activity("Security audit of the auth routes"), "security");
  assert.equal(activity("Restyle the sprite sheet"), "design");
  assert.equal(activity("Coordinating handoff with GreenCastle"), "meeting");
  // the priorities between neighbours
  assert.equal(activity("Fix failing test"), "fixing");
  assert.equal(activity("Fix CVE-2026-1234"), "security");
  assert.equal(activity("Docs PR merged"), "shipping");
  assert.equal(activity("Draft release notes"), "docs");
  assert.equal(activity("Please review the notes"), "reviewing");
  assert.equal(activity("Reviewing PR: add tests"), "reviewing");
  assert.equal(activity("Implemented secure cookies"), "building");
  assert.equal(activity("Synced branch with master"), "building");
  assert.equal(activity("Restyled the card"), "design");
});
