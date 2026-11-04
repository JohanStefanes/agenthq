// The team's own chat. Kept in Upstash Redis, so it works with the Mac off and across Vercel instances.
export type Talk = { id: string; from: string; text: string; ts: number; garden?: string };

export const MAX_TEXT = 1000;
const KEEP = 200;
const KEY = "talk";

// A message from untrusted input, or null if it is not one. Watchers have no name to write under.
export function toTalk(from: string, text: unknown, now: number, id: string, garden: string): Talk | null {
  if (!from || from === "watch" || typeof text !== "string") return null;
  const clean = text.trim();
  if (!clean || clean.length > MAX_TEXT) return null;
  return { id, from, text: clean, ts: now, garden };
}

// What one reader sees in a garden. Messages from before chats had gardens stay with the owner: they may be about anything.
export const talksFor = (talks: Talk[], garden: string, owner: boolean) => talks.filter((t) => t.garden === garden || (owner && !t.garden));

export async function redis(commands: (string | number)[][]) {
  const res = await fetch(`${process.env.KV_REST_API_URL}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}` },
    body: JSON.stringify(commands),
    cache: "no-store",
    signal: AbortSignal.timeout(3000), // the board reads this on every poll, a hung Redis must not stall it
  });
  if (!res.ok) throw new Error(`Redis: HTTP ${res.status}`);
  const out = (await res.json()) as { result?: unknown; error?: string }[];
  const failed = out.find((r) => r.error);
  if (failed) throw new Error(`Redis: ${failed.error}`);
  return out.map((r) => r.result);
}

// Newest first. shortcut: one list for all gardens, so a busy garden can push out a quiet one's messages; use a key per garden if that happens.
export async function recentTalks() {
  const [items] = await redis([["LRANGE", KEY, 0, KEEP - 1]]);
  return (items as string[]).map((s) => JSON.parse(s) as Talk);
}

export async function addTalk(talk: Talk) {
  await redis([
    ["LPUSH", KEY, JSON.stringify(talk)],
    ["LTRIM", KEY, 0, KEEP - 1],
  ]);
}
