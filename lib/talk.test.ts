import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_TEXT, talksFor, toTalk, type Talk } from "./talk.ts";

test("toTalk", () => {
  assert.deepEqual(toTalk("Dion", "  hi Johan ", 5, "a", "g"), { id: "a", from: "Dion", text: "hi Johan", ts: 5, garden: "g" });
  assert.equal(toTalk("Dion", "x".repeat(MAX_TEXT), 5, "a", "g")?.text.length, MAX_TEXT);
  assert.equal(toTalk("Dion", "x".repeat(MAX_TEXT + 1), 5, "a", "g"), null);
  assert.equal(toTalk("Dion", "   ", 5, "a", "g"), null);
  assert.equal(toTalk("Dion", 42, 5, "a", "g"), null);
  assert.equal(toTalk("", "hi", 5, "a", "g"), null);
  assert.equal(toTalk("watch", "hi", 5, "a", "g"), null);
});

test("a guest only sees their garden's chat, old messages stay with the owner", () => {
  const talk = (id: string, garden?: string): Talk => ({ id, from: "Dion", text: "hi", ts: 1, garden });
  const talks = [talk("here", "a"), talk("there", "b"), talk("old")];
  assert.deepEqual(talksFor(talks, "a", false).map((t) => t.id), ["here"]);
  assert.deepEqual(talksFor(talks, "a", true).map((t) => t.id), ["here", "old"]);
});
