import assert from "node:assert/strict";
import { test } from "node:test";
import { asking } from "./attention.ts";

const now = Date.parse("2026-10-31T12:00:00Z");
const msg = (sender: string, subject: string, minutesAgo: number, to: string[] = []) => ({
  sender,
  subject,
  excerpt: "",
  recipient_names: to,
  created_ts: new Date(now - minutesAgo * 60_000).toISOString(),
});

test("asking", () => {
  assert.equal(asking("A", [msg("A", "#115 ready, needs your OK to merge", 5)], now), "#115 ready, needs your OK to merge");
  assert.equal(asking("A", [msg("A", "Blocked on Johan: which DB?", 5)], now), "Blocked on Johan: which DB?");
  assert.equal(asking("A", [msg("A", "status update", 5, ["HumanOverseer"])], now), "status update");
  assert.equal(asking("A", [msg("A", "#55 pushed fixes", 5)], now), null);
  assert.equal(asking("A", [msg("A", "needs your OK", 200)], now), null); // too old
  // only the latest message counts
  assert.equal(asking("A", [msg("A", "merged #115", 1), msg("A", "needs your OK", 5)], now), null);
  // an Overseer reply clears it
  assert.equal(asking("A", [msg("HumanOverseer", "go", 1, ["A"]), msg("A", "needs your OK", 5)], now), null);
});
