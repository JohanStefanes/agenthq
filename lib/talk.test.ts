import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_TEXT, toTalk } from "./talk.ts";

test("toTalk", () => {
  assert.deepEqual(toTalk("Dion", "  hi Johan ", 5, "a"), { id: "a", from: "Dion", text: "hi Johan", ts: 5 });
  assert.equal(toTalk("Dion", "x".repeat(MAX_TEXT), 5, "a")?.text.length, MAX_TEXT);
  assert.equal(toTalk("Dion", "x".repeat(MAX_TEXT + 1), 5, "a"), null);
  assert.equal(toTalk("Dion", "   ", 5, "a"), null);
  assert.equal(toTalk("Dion", 42, 5, "a"), null);
  assert.equal(toTalk("", "hi", 5, "a"), null);
  assert.equal(toTalk("watch", "hi", 5, "a"), null);
});
