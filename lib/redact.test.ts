import assert from "node:assert/strict";
import { test } from "node:test";
import { publicHistory, publicState, redact } from "./redact.ts";
import type { HQState } from "./state";

test("redact hides common secret formats", () => {
  for (const secret of [
    "sk-ant-abcdefghijklmnop1234",
    "ghp_abcdefghijklmnopqrstuvwxyz1234",
    "github_pat_abcdefghijklmnopqrstuvwxyz",
    "AKIAABCDEFGHIJKLMNOP",
    "AIzaSyabcdefghijklmnopqrstuvwxyz123456",
    "npm_abcdefghijklmnopqrstuvwxyz",
    "whsec_abcdefghijklmnopqrst",
    "glpat-abcdefghijklmnopqrst",
    "hf_abcdefghijklmnopqrstuvwxyz",
    "xoxb-1234567890-abcdef",
    "eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.abcdefghijklmnop",
    "-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----",
  ]) {
    assert.equal(redact(`look: ${secret} ok`), "look: [redacted] ok", secret);
  }
  assert.equal(redact("Authorization: Bearer abcdefghijklmnop1234"), "Authorization: Bearer [redacted]");
  assert.equal(redact("Authorization: Basic dXNlcjpodW50ZXIyMg=="), "Authorization: Basic [redacted]");
  assert.equal(redact("postgres://me:hunter22@db.example.com/x"), "postgres://me:[redacted]@db.example.com/x");
  assert.equal(redact('HQ_PASSWORD=hunter22'), "HQ_PASSWORD=[redacted]");
  assert.equal(redact('"api_key": "abcdef123"'), '"api_key": "[redacted]"');
});

test("redact leaves ordinary text alone", () => {
  for (const text of ["PR #55 is ready, password reset flow done", "task-runner and risk-free tests", "see https://github.com/a/b"]) {
    assert.equal(redact(text), text);
  }
});

test("the public view has no message texts but keeps the rest", () => {
  const chat = [{ id: 1, sender: "A", owner: "?", avatar: "", text: "subject", body: "private", to: [], ts: "" }];
  const state = { at: "", heroes: [], quests: null, chat, locks: [] } as unknown as HQState;
  assert.deepEqual(publicState(state).chat, [{ ...chat[0], body: "" }]);
  assert.equal(state.chat[0].body, "private");
  assert.deepEqual(publicHistory([{ sender: "A", subject: "s", excerpt: "private", ts: "" }]), [{ sender: "A", subject: "s", excerpt: "", ts: "" }]);
});
