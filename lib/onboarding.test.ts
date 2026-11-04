import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_TOOLS, agentsText, connectCommand, inviteMessage, setupPrompt } from "./onboarding.ts";

test("every tool's command carries the URL and the key", () => {
  for (const { id } of AGENT_TOOLS) {
    const command = connectCommand(id, "https://hq.test/api/mcp", "Dion.secret");
    assert.ok(command.includes("https://hq.test/api/mcp"), id);
    assert.ok(command.includes("Dion.secret"), id);
  }
});

test("the one-paste setup holds the command and the repo text", () => {
  const prompt = setupPrompt("codex", "https://hq.test/api/mcp", "Dion.secret", "my-garden");
  assert.ok(prompt.includes(connectCommand("codex", "https://hq.test/api/mcp", "Dion.secret")));
  assert.ok(prompt.includes(agentsText("my-garden")));
});

test("the invite message names the person and holds the link", () => {
  const message = inviteMessage("Dion", "https://hq.test/?as=Dion&invite=x");
  assert.ok(message.startsWith("Hi Dion"));
  assert.ok(message.includes("https://hq.test/?as=Dion&invite=x"));
});

test("the repo text names the garden", () => {
  assert.ok(agentsText("my-garden").includes('human_key "my-garden"'));
});
