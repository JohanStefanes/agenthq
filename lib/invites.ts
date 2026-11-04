import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isOwner } from "./owner.ts";
import { cleanName } from "./presence.ts";
import { redis } from "./talk.ts";

// Watch reads the board without message texts. Join also reads them, chats and writes to agents, always under the invited name.
export type Role = "watch" | "join";
export type Invite = { name: string; role: Role; gardens: string[]; at: number };

// One invite per name, in Redis so revoking one reaches every instance. Only the token's hash is stored: Redis alone can't make a link.
const KEY = "invites";
const field = (name: string) => name.toLowerCase();
const hashOf = (token: string) => createHash("sha256").update(token).digest();

export const inviteLookup = (name: string) => ["HGET", KEY, field(name)];

// The invite a stored entry holds, if this is its token. Constant-time compare, so response timing does not leak it.
export function matchInvite(stored: unknown, token: unknown): Invite | null {
  if (typeof stored !== "string" || typeof token !== "string" || !token) return null;
  const { hash, ...invite } = JSON.parse(stored) as Invite & { hash: string };
  return timingSafeEqual(hashOf(token), Buffer.from(hash, "base64url")) ? invite : null;
}

// An invite to create, from untrusted input, or the reason it is not one. Gardens keep the given order, so the first is where a guest lands.
export function toInvite(input: { name?: unknown; role?: unknown; gardens?: unknown }, known: string[]): Omit<Invite, "at"> | string {
  const name = typeof input.name === "string" ? cleanName(input.name) : "";
  if (!name || name === "watch" || isOwner(name)) return "Say who to invite.";
  if (input.role !== "watch" && input.role !== "join") return "Pick watch or join.";
  const picked = input.gardens;
  if (!Array.isArray(picked) || !picked.length) return "Pick at least one garden.";
  if (picked.some((slug) => !known.includes(slug))) return "No such garden.";
  return { name, role: input.role, gardens: known.filter((slug) => picked.includes(slug)) };
}

// Inviting a name again replaces its invite, so the old link stops working. The token is only ever returned here.
export async function createInvite(invite: Omit<Invite, "at">, now: number, run = redis) {
  const token = randomBytes(32).toString("base64url");
  const hash = hashOf(token).toString("base64url");
  await run([["HSET", KEY, field(invite.name), JSON.stringify({ ...invite, at: now, hash })]]);
  return token;
}

// Upstash returns a hash as a flat [field, value, field, value] list. Newest first, without the hashes.
export async function listInvites(run = redis): Promise<Invite[]> {
  const [flat] = await run([["HGETALL", KEY]]);
  return ((flat ?? []) as string[])
    .filter((_, i) => i % 2 === 1)
    .map((s) => {
      const { hash: _hash, ...invite } = JSON.parse(s) as Invite & { hash: string };
      return invite;
    })
    .sort((a, b) => b.at - a.at);
}

export async function revokeInvite(name: string, run = redis) {
  await run([["HDEL", KEY, field(name)]]);
}
