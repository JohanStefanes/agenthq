import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isOwner, taggable } from "./owner.ts";
import { cleanName } from "./presence.ts";
import { redis } from "./talk.ts";

// Watch reads the board without message texts. Join also reads them, chats and writes to agents, always under the invited name.
export type Role = "watch" | "join";
export type Invite = { name: string; role: Role; gardens: string[]; at: number };
type Stored = Invite & { hash: string };

// One invite per name, in Redis so revoking one reaches every instance. Only the token's hash is stored: Redis alone can't make a link.
const KEY = "invites";
const field = (name: string) => name.toLowerCase();
const hashOf = (token: string) => createHash("sha256").update(token).digest();
const same = (token: string, hash: string) => timingSafeEqual(hashOf(token), Buffer.from(hash, "base64url"));
const visible = ({ hash: _hash, ...invite }: Stored): Invite => invite;
// Agent keys, apart from the invites so a new key can't write back a revoked or replaced invite. Each names the invite it belongs to, by its hash.
const KEYS = "agent-keys";
type StoredKey = { invite: string; hash: string };
// The agents a guest's key made, per garden. /api/mcp only lets them act as these.
const agentsKey = (name: string) => `agents-of:${field(name)}`;

export const inviteLookup = (name: string) => ["HGET", KEY, field(name)];
export const agentKeyLookup = (name: string) => ["HGET", KEYS, field(name)];

// The invite a stored entry holds, if this is its token. Constant-time compare, so response timing does not leak it.
export function matchInvite(stored: unknown, token: unknown): Invite | null {
  if (typeof stored !== "string" || typeof token !== "string" || !token) return null;
  const invite = JSON.parse(stored) as Stored;
  return same(token, invite.hash) ? visible(invite) : null;
}

// The same for an agent key, which only a guest invited to join can have. It only counts for the invite it was made for.
export function matchAgentKey(stored: unknown, storedKey: unknown, key: string): Invite | null {
  if (typeof stored !== "string" || typeof storedKey !== "string" || !key) return null;
  const invite = JSON.parse(stored) as Stored;
  const { invite: madeFor, hash } = JSON.parse(storedKey) as StoredKey;
  return invite.role === "join" && madeFor === invite.hash && same(key, hash) ? visible(invite) : null;
}

// A new agent key for this guest, replacing any old one, or null if they have no invite. The name is part of it, so one header says who is asking.
export async function createAgentKey(name: string, run = redis) {
  const [stored] = await run([inviteLookup(name)]);
  if (typeof stored !== "string") return null;
  const secret = randomBytes(32).toString("base64url");
  const entry: StoredKey = { invite: (JSON.parse(stored) as Stored).hash, hash: hashOf(secret).toString("base64url") };
  await run([["HSET", KEYS, field(name), JSON.stringify(entry)]]);
  return `${encodeURIComponent(name)}.${secret}`;
}

export const addAgent = (guest: string, garden: string, agent: string, run = redis) => run([["SADD", agentsKey(guest), `${garden}/${agent}`]]);
export const countAgents = async (guest: string, run = redis) => Number((await run([["SCARD", agentsKey(guest)]]))[0]);
export const ownsAgent = async (guest: string, garden: string, agent: string, run = redis) =>
  Number((await run([["SISMEMBER", agentsKey(guest), `${garden}/${agent}`]]))[0]) === 1;

// An invite to create, from untrusted input, or the reason it is not one. Gardens keep the given order, so the first is where a guest lands.
export function toInvite(input: { name?: unknown; role?: unknown; gardens?: unknown }, known: string[]): Omit<Invite, "at"> | string {
  const name = typeof input.name === "string" ? cleanName(input.name) : "";
  if (!name || name === "watch" || isOwner(name)) return "Say who to invite.";
  if (!taggable(name)) return "Use one capitalized word as the name.";
  if (input.role !== "watch" && input.role !== "join") return "Pick watch or join.";
  const picked = input.gardens;
  if (!Array.isArray(picked) || !picked.length) return "Pick at least one garden.";
  if (picked.some((slug) => !known.includes(slug))) return "No such garden.";
  return { name, role: input.role, gardens: known.filter((slug) => picked.includes(slug)) };
}

// Inviting a name again replaces its invite, so the old link and agent key stop working and its old agents are no longer theirs. The token is only ever returned here.
export async function createInvite(invite: Omit<Invite, "at">, now: number, run = redis) {
  const token = randomBytes(32).toString("base64url");
  const hash = hashOf(token).toString("base64url");
  await run([["HSET", KEY, field(invite.name), JSON.stringify({ ...invite, at: now, hash })], ["HDEL", KEYS, field(invite.name)], ["DEL", agentsKey(invite.name)]]);
  return token;
}

const values = (flat: unknown) => ((flat ?? []) as string[]).filter((_, i) => i % 2 === 1);

// Upstash returns a hash as a flat [field, value, field, value] list. Newest first, without the hashes, saying who has an agent key.
export async function listInvites(run = redis): Promise<(Invite & { agent: boolean })[]> {
  const [flat, keys] = await run([["HGETALL", KEY], ["HGETALL", KEYS]]);
  const madeFor = new Set(values(keys).map((s) => (JSON.parse(s) as StoredKey).invite));
  return values(flat)
    .map((s) => JSON.parse(s) as Stored)
    .map((stored) => ({ ...visible(stored), agent: madeFor.has(stored.hash) }))
    .sort((a, b) => b.at - a.at);
}

export async function revokeInvite(name: string, run = redis) {
  await run([["HDEL", KEY, field(name)], ["HDEL", KEYS, field(name)], ["DEL", agentsKey(name)]]);
}
