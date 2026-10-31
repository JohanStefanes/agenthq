import assert from "node:assert/strict";
import { test } from "node:test";
import { workingOn } from "./prs.ts";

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
