import { createHash, timingSafeEqual } from "node:crypto";

const digest = (s: string) => createHash("sha256").update(s).digest();

// The board is public, so anything private needs HQ_PASSWORD. Constant-time compare, so response timing does not leak it.
export function passwordOk(password: unknown) {
  const secret = process.env.HQ_PASSWORD;
  return !!secret && typeof password === "string" && timingSafeEqual(digest(password), digest(secret));
}
