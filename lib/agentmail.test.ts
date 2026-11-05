import assert from "node:assert/strict";
import { test } from "node:test";

test("a server that can't be reached says so instead of 'fetch failed'", async () => {
  process.env.AGENT_MAIL_URL = "http://127.0.0.1:9"; // discard port: nothing listens
  const { getProjects } = await import("./agentmail.ts");
  await assert.rejects(getProjects(), /Agent Mail is unreachable/);
});
