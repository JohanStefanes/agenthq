import assert from "node:assert/strict";
import { test } from "node:test";
import { canPlay, inviteOk, inviteToken, passwordOk } from "./auth.ts";

test("invites", () => {
  delete process.env.HQ_PASSWORD;
  assert.equal(inviteToken("Lena"), null);
  assert.equal(inviteOk("Lena", "anything"), false);

  process.env.HQ_PASSWORD = "secret";
  const token = inviteToken("Lena");
  assert.equal(inviteOk("Lena", token), true);
  assert.equal(inviteOk("Mara", token), false); // an invite is for one name
  assert.equal(inviteOk("lena", token), false);
  assert.equal(inviteOk("Lena", "wrong"), false);
  assert.equal(inviteOk("Lena", undefined), false);
  assert.equal(passwordOk(token), false); // and is no password
});

test("who may play", () => {
  process.env.HQ_PASSWORD = "secret";
  assert.equal(canPlay("Johan", "secret", ""), true);
  assert.equal(canPlay("Johan", "wrong", ""), false);
  assert.equal(canPlay("Dion", "", ""), false);
  assert.equal(canPlay("Lena", "", inviteToken("Lena")), true);
  assert.equal(canPlay("Mara", "", inviteToken("Lena")), false);
  for (const owner of ["Johan", "johan", "JOHAN"]) assert.equal(canPlay(owner, "", inviteToken(owner)), false); // never by invite, even with a valid token
});
