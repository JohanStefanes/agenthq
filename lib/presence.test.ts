import assert from "node:assert/strict";
import { test } from "node:test";
import { checkIn, isKicked, kick, KICK_MS, MAX_PLAYERS, prune, STALE_MS, toPlayer, type Player } from "./presence.ts";

const now = 1_000_000;

test("toPlayer", () => {
  assert.deepEqual(toPlayer({ name: "Dion", left: 40, top: 60, face: "l", walk: "2" }, now), { name: "Dion", left: 40, top: 60, face: "l", walk: "2", ts: now });
  assert.equal(toPlayer({ name: "<b>Eve</b>", left: 1, top: 1 }, now)?.name, "bEve/b"); // markup stripped
  assert.equal(toPlayer({ name: "x".repeat(40), left: 1, top: 1 }, now)?.name.length, 24);
  assert.deepEqual([toPlayer({ name: "A", left: -5, top: 900 }, now)?.left, toPlayer({ name: "A", left: -5, top: 900 }, now)?.top], [0, 100]);
  assert.equal(toPlayer({ name: "A", left: 1, top: 1, face: "up", walk: "9" }, now)?.walk, "");
  assert.equal(toPlayer({ name: "  ", left: 1, top: 1 }, now), null);
  assert.equal(toPlayer({ name: "watch", left: 1, top: 1 }, now), null);
  assert.equal(toPlayer({ name: "A", left: NaN, top: 1 }, now), null);
  assert.equal(toPlayer({ name: "A", left: "1", top: 1 }, now), null);
  assert.equal(toPlayer(null, now), null);
});

test("prune and checkIn", () => {
  const players = new Map<string, Player>();
  const p = (name: string, ts: number) => ({ name, left: 1, top: 1, face: "r" as const, walk: "" as const, ts });
  checkIn(players, p("Old", now - STALE_MS - 1), now - STALE_MS - 1);
  assert.deepEqual(checkIn(players, p("Dion", now), now).map((x) => x.name), ["Dion"]); // Old went stale
  for (let i = 0; i < MAX_PLAYERS + 5; i++) checkIn(players, p(`P${i}`, now), now);
  assert.equal(players.size, MAX_PLAYERS);
  checkIn(players, p("Dion", now + 1), now + 1); // existing players can still check in when full
  assert.equal(players.get("Dion")?.ts, now + 1);
  assert.equal(prune(players, now + STALE_MS + 2).length, 0);
});

test("kick", () => {
  const players = new Map<string, Player>();
  const kicked = new Map<string, number>();
  const p = (name: string) => ({ name, left: 1, top: 1, face: "r" as const, walk: "" as const, ts: now });
  checkIn(players, p("Lena"), now);
  checkIn(players, p("lena"), now);
  checkIn(players, p("Dion"), now);
  kick([players], kicked, "LENA", now);
  assert.deepEqual([...players.keys()], ["Dion"]); // every spelling goes, nobody else does
  assert.equal(isKicked(kicked, "Lena", now + KICK_MS - 1), true);
  assert.equal(isKicked(kicked, "Dion", now), false);
  assert.equal(isKicked(kicked, "lena", now + KICK_MS), false); // lockout over
  assert.equal(kicked.size, 0);
});
