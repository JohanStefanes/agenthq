import { createHash, timingSafeEqual } from "node:crypto";
import { agentKeyLookup, inviteLookup, matchAgentKey, matchInvite, type Invite } from "./invites.ts";
import { isOwner } from "./owner.ts";
import { redis } from "./talk.ts";

const digest = (s: string) => createHash("sha256").update(s).digest();

// The board is on a public URL, so reading it needs HQ_PASSWORD or an invite. Constant-time compare, so response timing does not leak it.
export function passwordOk(password: unknown) {
  const secret = process.env.HQ_PASSWORD;
  return !!secret && typeof password === "string" && timingSafeEqual(digest(password), digest(secret));
}

// Ignoring case, like the kick itself, so "lena" cannot get around a kicked "Lena".
export const kickKey = (name: string) => `kicked:${name.toLowerCase()}`;

// Presence checks a guest every second, so one Redis call per guest every few seconds instead. A revoke or kick reaches other instances this much later.
const GUEST_CACHE_MS = 5000;
// Only names with an invite are kept, so made-up names cannot fill memory.
const guests = new Map<string, { kicked: unknown; stored: unknown; storedKey: unknown; until: number }>();
// Counts forgets, so a read already under way can't put back what a revoke or kick just removed.
let forgets = 0;
export const forgetGuest = (name: string) => {
  forgets++;
  guests.delete(name.toLowerCase());
};

async function guestRecord(name: string, run: typeof redis) {
  const key = name.toLowerCase();
  const now = Date.now();
  const hit = guests.get(key);
  if (hit && hit.until > now) return hit;
  const before = forgets;
  const [kicked, stored, storedKey] = await run([["GET", kickKey(name)], inviteLookup(name), agentKeyLookup(name)]);
  const record = { kicked, stored, storedKey, until: now + GUEST_CACHE_MS };
  if (stored && before === forgets) guests.set(key, record);
  else guests.delete(key);
  return record;
}

// Who is reading: the password holder is "full", an invited guest their invite, anyone else gets the refusal.
// A guest's name comes URI-encoded, because headers can't carry every name.
export async function readerOf(req: Request, run = redis): Promise<"full" | Invite | Response> {
  const password = req.headers.get("x-hq-password");
  const token = req.headers.get("x-hq-invite");
  if (!password && token) {
    let name = "";
    try {
      name = decodeURIComponent(req.headers.get("x-hq-name") ?? "");
    } catch {} // a broken name is just not invited
    // The owner's name can't be invited, so an invite never makes you the owner.
    if (name && !isOwner(name)) {
      // In Redis, because each route may run in its own instance. Fails closed like refuse.
      try {
        const { kicked, stored } = await guestRecord(name, run);
        const invite = matchInvite(stored, token);
        if (invite) return kicked ? no("You were kicked.", 401) : invite;
      } catch {
        return no("The invite check is unavailable, try again soon.", 503);
      }
    }
  }
  return (await refuse(req, password, run)) ?? "full";
}

// The guest an agent key belongs to, or the refusal. The key starts with the guest's URI-encoded name.
export async function agentOf(req: Request, run = redis): Promise<Invite | Response> {
  const refused = no("Wrong agent key.", 401);
  const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? "";
  const dot = token.lastIndexOf(".");
  if (dot < 1) return refused;
  let name = "";
  try {
    name = decodeURIComponent(token.slice(0, dot));
  } catch {
    return refused;
  }
  if (isOwner(name)) return refused;
  try {
    const { kicked, stored, storedKey } = await guestRecord(name, run);
    const guest = matchAgentKey(stored, storedKey, token.slice(dot + 1));
    return guest && !kicked ? guest : refused;
  } catch {
    return no("The key check is unavailable, try again soon.", 503);
  }
}

// Like readerOf, for routes that take the password in the body.
export async function askerOf(req: Request, password: unknown, run = redis): Promise<"full" | Invite | Response> {
  if (typeof password === "string" && password) return (await refuse(req, password, run)) ?? "full";
  return readerOf(req, run);
}

// Who may take part: the password holder or a guest invited to join. Watching guests are refused.
export async function memberOf(req: Request, password: unknown, run = redis): Promise<"full" | Invite | Response> {
  const asker = await askerOf(req, password, run);
  if (asker instanceof Response || asker === "full" || asker.role === "join") return asker;
  return no("Your invite can only watch.", 403);
}

// What one guest may send per minute, per kind. Guests write to agents that obey them, and every message pushes out an old one.
export const MAX_GUEST_WRITES = 20;

// The response refusing this write, or null if it may go ahead. The owner has no limit. Fails closed like refuse.
// shortcut: a fixed window, so up to twice the limit can pass around the turn of a minute; use a sliding window if that matters.
export async function throttled(member: "full" | Invite, kind: string, run = redis, max = MAX_GUEST_WRITES): Promise<Response | null> {
  if (member === "full") return null;
  const key = `rate:${kind}:${member.name.toLowerCase()}:${Math.floor(Date.now() / 60_000)}`;
  try {
    const [count] = await run([["INCR", key], ["EXPIRE", key, 120, "NX"]]);
    return Number(count) > max ? no("Too many messages. Try again in a minute.", 429) : null;
  } catch {
    return no("The limit check is unavailable, try again soon.", 503);
  }
}

// Wrong passwords one address may try per window. A team that mistypes a few times is fine; guessing is not.
export const MAX_FAILS = 10;
const WINDOW_S = 15 * 60;
// Polls send the password every second, so a recent all-clear saves a Redis call per poll.
// Safe because only the right password gets here: whoever holds it has nothing left to guess.
const TRUST_MS = 60_000;
const trusted = new Map<string, number>();

// Vercel sets this header itself, so a client cannot fake its address.
export const ipOf = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";

// One IPv6 customer holds a whole /64, which would otherwise be a fresh counter for every batch of guesses.
export const lockoutKey = (ip: string) => `auth-fails:${ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip}`;

const no = (error: string, status: number) => Response.json({ error }, { status });

// The response refusing this password, or null if it is right. Use this, not passwordOk, on anything that takes a password from a request.
// Fails closed: without Redis there is no lockout, so nothing private opens.
export async function refuse(req: Request, password: unknown, run = redis): Promise<Response | null> {
  const ok = passwordOk(password);
  // No attempt at all, such as a viewer without a password: nothing was guessed.
  if (!ok && (typeof password !== "string" || !password)) return no("Wrong password.", 401);
  const ip = ipOf(req);
  const now = Date.now();
  if (ok && (trusted.get(ip) ?? 0) > now) return null;
  const key = lockoutKey(ip);
  const locked = no("Too many wrong passwords. Try again in 15 minutes.", 429);
  try {
    if (ok) {
      // Checked for the right password too, or it would still work as a test during the lockout.
      const [fails] = await run([["GET", key]]);
      if (Number(fails) >= MAX_FAILS) return locked;
      for (const [k, until] of trusted) if (until <= now) trusted.delete(k);
      trusted.set(ip, now + TRUST_MS);
      return null;
    }
    const [fails] = await run([["INCR", key], ["EXPIRE", key, WINDOW_S, "NX"]]);
    return Number(fails) >= MAX_FAILS ? locked : no("Wrong password.", 401);
  } catch {
    return no("The password check is unavailable, try again soon.", 503);
  }
}
