import assert from "node:assert/strict";
import test from "node:test";
import { feedOf, until } from "./panel.ts";
import type { Chat } from "./state.ts";

const msg = (id: number, sender: string, to: string[], ts: string) => ({ id, sender, to, ts }) as Chat;
const chat = [msg(3, "A", ["B"], "2026-01-01T03:00:00Z"), msg(2, "B", ["A", "C"], "2026-01-01T02:00:00Z"), msg(1, "C", ["B"], "2026-01-01T01:00:00Z")];
const ids = (m: Chat[]) => m.map((x) => x.id);

test("the feed holds what an agent sent and received, newest first", () => {
  assert.deepEqual(ids(feedOf(chat, "A")), [3, 2]);
  assert.deepEqual(ids(feedOf(chat, "C")), [2, 1]);
  assert.deepEqual(ids(feedOf(chat, "Nobody")), []);
});

test("the feed stops at the replay's time", () => {
  assert.deepEqual(ids(feedOf(chat, "B", Date.parse("2026-01-01T02:00:00Z"))), [2, 1]);
});

test("a lock says how long it has left", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  assert.equal(until("2026-01-01T00:00:30Z", now), "<1m left");
  assert.equal(until("2026-01-01T00:12:00Z", now), "12m left");
  assert.equal(until("2026-01-01T00:59:50Z", now), "1h left");
  assert.equal(until("2026-01-01T03:00:00Z", now), "3h left");
  assert.equal(until("2025-12-31T23:59:00Z", now), "expired");
});
