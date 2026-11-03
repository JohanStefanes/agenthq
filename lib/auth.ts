import { createHash, createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { isOwner } from "./owner.ts";
import { redis } from "./talk.ts";

const digest = (s: string) => createHash("sha256").update(s).digest();

// The board is on a public URL, so reading it needs HQ_PASSWORD or an invite. Constant-time compare, so response timing does not leak it.
export function passwordOk(password: unknown) {
  const secret = process.env.HQ_PASSWORD;
  return !!secret && typeof password === "string" && timingSafeEqual(digest(password), digest(secret));
}

// scrypt, because guests hold a token signed with this key: a plain hash would let them guess HQ_PASSWORD offline.
// Cached since presence checks it every second; changing HQ_PASSWORD redeploys, which starts fresh and voids all invites.
let inviteKey: Buffer | undefined;

// The token in an invite link. No store: it proves the owner invited this exact name.
// shortcut: one invite can't be revoked (kick locks it out for an hour, a new HQ_PASSWORD voids all); store invites in Redis if that matters.
export function inviteToken(name: string) {
  const secret = process.env.HQ_PASSWORD;
  if (!secret) return null;
  inviteKey ??= scryptSync(secret, "agent-hq-invite", 32);
  return createHmac("sha256", inviteKey).update(name).digest("base64url");
}

export function inviteOk(name: string, token: unknown) {
  const expected = inviteToken(name);
  return !!expected && typeof token === "string" && timingSafeEqual(digest(token), digest(expected));
}

// Only the password holder or someone invited walks the map. The owner's name can't be invited, so an invite never makes you the owner.
export const canPlay = (name: string, password: unknown, invite: unknown) => passwordOk(password) || (!isOwner(name) && inviteOk(name, invite));

export const kickKey = (name: string) => `kicked:${name}`;

// Who is reading: the password holder sees everything, an invited guest the redacted view, anyone else gets the refusal.
// A guest's name comes URI-encoded, because headers can't carry every name.
export async function readerOf(req: Request, run = redis): Promise<"full" | "guest" | Response> {
  const password = req.headers.get("x-hq-password");
  if (!password) {
    let name = "";
    try {
      name = decodeURIComponent(req.headers.get("x-hq-name") ?? "");
    } catch {} // a broken name is just not invited
    if (canPlay(name, null, req.headers.get("x-hq-invite"))) {
      // In Redis, because each route may run in its own instance. Fails closed like refuse.
      try {
        const [kicked] = await run([["GET", kickKey(name)]]);
        return kicked ? no("You were kicked.", 401) : "guest";
      } catch {
        return no("The invite check is unavailable, try again soon.", 503);
      }
    }
  }
  return (await refuse(req, password, run)) ?? "full";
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
