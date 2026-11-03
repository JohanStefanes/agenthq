import assert from "node:assert/strict";
import { test } from "node:test";
import { toPR, workingOn, repoOf } from "./prs.ts";

const now = Date.parse("2026-10-31T06:00:00Z");
const msg = (sender: string, subject: string, minutesAgo: number) => ({
  sender,
  subject,
  excerpt: "",
  created_ts: new Date(now - minutesAgo * 60_000).toISOString(),
});

test("workingOn", () => {
  const messages = [msg("A", "Re: #58 fixes", 2), msg("B", "PR #580 merged", 1), msg("C", "#57 review", 45)];
  assert.equal(workingOn({ number: 58 }, messages, now)?.sender, "A");
  assert.equal(workingOn({ number: 580 }, messages, now)?.sender, "B");
  assert.equal(workingOn({ number: 57 }, messages, now), undefined); // too old
  assert.equal(workingOn({ number: 5 }, messages, now), undefined); // "#58" is not "#5"
});

test("toPR", () => {
  const node = (state: string | null, decision: string | null, mergeable = "MERGEABLE") =>
    ({
      number: 1,
      title: "t",
      url: "u",
      isDraft: false,
      updatedAt: "x",
      mergeable,
      reviewDecision: decision,
      commits: { nodes: [{ commit: { statusCheckRollup: state ? { state } : null } }] },
    }) as Parameters<typeof toPR>[0];
  assert.deepEqual(
    [toPR(node("SUCCESS", "APPROVED")).ci, toPR(node("SUCCESS", "APPROVED")).review, toPR(node("SUCCESS", "APPROVED")).conflict],
    ["pass", "approved", false],
  );
  assert.equal(toPR(node("FAILURE", null)).ci, "fail");
  assert.equal(toPR(node("PENDING", "REVIEW_REQUIRED")).review, "pending");
  assert.equal(toPR(node(null, "CHANGES_REQUESTED", "CONFLICTING")).conflict, true);
  assert.equal(toPR(node(null, null)).ci, null);
});

test("repoOf", () => {
  assert.equal(repoOf("x", false, "a=me/a, x=me/x"), "me/x");
  assert.equal(repoOf("nope", false, "a=me/a"), null);
  assert.equal(repoOf("x", false, ""), null);
  assert.match(repoOf("x", true, "x=me/x") ?? "", /\//); // home keeps its own repo
});
