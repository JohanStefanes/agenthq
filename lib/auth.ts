import { createHash, createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { isOwner } from "./owner.ts";

const digest = (s: string) => createHash("sha256").update(s).digest();

// The board is public, so anything private needs HQ_PASSWORD. Constant-time compare, so response timing does not leak it.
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
