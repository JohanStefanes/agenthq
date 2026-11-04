import assert from "node:assert/strict";
import { test } from "node:test";
import { owner, taggable } from "./owner.ts";

test("taggable", () => {
  for (const name of ["Dion", "Zoë", "François"]) assert.equal(taggable(name), true, name);
  for (const name of ["dion", "Anna Maria", "Anne-Marie", "LENA", "Le(Na)", ""]) assert.equal(taggable(name), false, name);
});

test("owner", () => {
  assert.equal(owner({ program: "codex", task_description: "backend #23" }), "Dion");
  assert.equal(owner({ program: "claude-code", task_description: "frontend" }), "Johan");
  assert.equal(owner({ program: "claude-code", task_description: "Dion's review agent" }), "Dion");
  assert.equal(owner({ program: "codex", task_description: "backend, Johan coordination" }), "Dion");
  assert.equal(owner({ program: "codex", task_description: "helper (Johan)" }), "Johan");
  assert.equal(owner({ program: "claude-code", task_description: "Johan's agent" }), "Johan");
  assert.equal(owner({ program: "gemini", task_description: "" }), "?");
  assert.equal(owner({ program: "codex-cli", task_description: "backend" }), "Dion");
  assert.equal(owner({ program: "codex-cli via Smithers", task_description: "docs" }), "Dion");
  assert.equal(owner({ program: "claude-code via codex", task_description: "review" }), "Johan");
  assert.equal(owner({ program: "claude-code", task_description: "#12 voice (Lena)" }), "Lena");
  assert.equal(owner({ program: "codex", task_description: "frontend (WIP)" }), "Dion");
  assert.equal(owner({ program: "claude-code", task_description: "helper (François)" }), "François");
});
