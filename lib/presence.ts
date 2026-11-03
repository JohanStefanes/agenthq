// Who else is walking around HQ right now. The site is public, so everything from the client is checked here.
export type Player = { name: string; left: number; top: number; face: "l" | "r"; walk: "" | "1" | "2"; ts: number };

// A player that has not checked in this long has closed the tab.
export const STALE_MS = 10_000;
// Enough for the team; stops anyone filling memory with fake players.
export const MAX_PLAYERS = 50;

// How long a kicked name stays locked out; an open tab would otherwise check straight back in.
export const KICK_MS = 60 * 60_000;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// A name from untrusted input: plain text of at most 24 characters.
export const cleanName = (name: string) => name.replace(/[<>&"'`\\]|[\u0000-\u001f\u007f]/g, "").trim().slice(0, 24);

// A player from untrusted JSON, or null if it is not one: plain-text name of at most 24 characters, position on the map.
export function toPlayer(input: unknown, now: number): Player | null {
  if (!input || typeof input !== "object") return null;
  const { name, left, top, face, walk } = input as Record<string, unknown>;
  if (typeof name !== "string" || typeof left !== "number" || typeof top !== "number") return null;
  if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
  const clean = cleanName(name);
  if (!clean || clean === "watch") return null;
  return {
    name: clean,
    left: clamp(left, 0, 100),
    top: clamp(top, 0, 100),
    face: face === "l" ? "l" : "r",
    walk: walk === "1" || walk === "2" ? walk : "",
    ts: now,
  };
}

// Drops players who stopped checking in, then everyone left.
export function prune(players: Map<string, Player>, now: number) {
  for (const [name, p] of players) if (now - p.ts > STALE_MS) players.delete(name);
  return [...players.values()];
}

// Removes a player from every room and locks the name out, ignoring case so "lena" cannot replace a kicked "Lena".
export function kick(rooms: Iterable<Map<string, Player>>, kicked: Map<string, number>, name: string, now: number) {
  const key = name.toLowerCase();
  for (const players of rooms) for (const n of players.keys()) if (n.toLowerCase() === key) players.delete(n);
  kicked.set(key, now + KICK_MS);
}

// Whether a name is locked out right now. Expired lockouts are forgotten.
export function isKicked(kicked: Map<string, number>, name: string, now: number) {
  const key = name.toLowerCase();
  const until = kicked.get(key);
  if (until === undefined) return false;
  if (now < until) return true;
  kicked.delete(key);
  return false;
}

// Records a player's check-in (a new one only while there is room) and returns everyone online.
export function checkIn(players: Map<string, Player>, p: Player, now: number) {
  prune(players, now);
  if (players.has(p.name) || players.size < MAX_PLAYERS) players.set(p.name, p);
  return [...players.values()];
}
