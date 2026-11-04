import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const SCRIPT = join(import.meta.dirname, "../scripts/agent-heartbeat.py");
const macOnly = { skip: process.platform !== "darwin" }; // it runs on the Mac's own Python

// A fake home and a fake Agent Mail that records what it gets.
async function setup() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "beat-")));
  const calls: { headers: IncomingHttpHeaders; body: { params: { name: string; arguments: Record<string, unknown> } } }[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      calls.push({ headers: req.headers, body: JSON.parse(body) });
      res.end("{}");
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  after(() => {
    server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp/`;
  writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { "mcp-agent-mail": { url, headers: { Authorization: "Bearer t0ken" } } } }));
  const run = (input: unknown) => spawnSync("/usr/bin/python3", ["-I", SCRIPT], { input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8", timeout: 10_000, env: { ...process.env, HOME: home } });
  const stateOf = (session: string) => join(home, ".agenthq/heartbeat", `${session}.json`);
  return { home, calls, run, stateOf };
}
const quiet = () => new Promise((done) => setTimeout(done, 300));
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((done) => setTimeout(done, 50));
};
const registration = (session = "s1", tool = "mcp__mcp-agent-mail__macro_start_session") => ({
  session_id: session,
  tool_name: tool,
  tool_input: { human_key: "/dev/x" },
  tool_response: [{ type: "text", text: JSON.stringify({ project: { human_key: "/dev/x" }, agent: { name: "BlueFox" } }) }],
});
const edit = { session_id: "s1", tool_name: "Edit" };

test("a registration is remembered and counts as the first sign of life", macOnly, async () => {
  const { calls, run, stateOf } = await setup();
  const out = run(registration());
  assert.equal(out.status, 0);
  assert.equal(out.stdout, "");
  const state = JSON.parse(readFileSync(stateOf("s1"), "utf8"));
  assert.equal(state.project, "/dev/x");
  assert.equal(state.agent, "BlueFox");
  run(edit); // within the minute
  await quiet();
  assert.equal(calls.length, 0);
});

test("after a minute it peeks at the inbox once, leaving messages unread", macOnly, async () => {
  const { calls, run, stateOf } = await setup();
  run(registration());
  writeFileSync(stateOf("s1"), JSON.stringify({ project: "/dev/x", agent: "BlueFox", last: Date.now() / 1000 - 61 }));
  const out = run(edit);
  assert.equal(out.status, 0);
  assert.equal(out.stdout, "");
  run(edit); // right after: the minute starts again
  await until(() => calls.length > 0);
  await quiet();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.authorization, "Bearer t0ken");
  assert.equal(calls[0].body.params.name, "fetch_inbox");
  assert.deepEqual(calls[0].body.params.arguments, { project_key: "/dev/x", agent_name: "BlueFox", mark_read: false, limit: 1 });
});

test("register_agent counts too, with the project from its arguments", macOnly, async () => {
  const { run, stateOf } = await setup();
  run({ session_id: "s2", tool_name: "mcp__mcp-agent-mail__register_agent", tool_input: { project_key: "/dev/y" }, tool_response: JSON.stringify({ name: "RedOwl" }) });
  const state = JSON.parse(readFileSync(stateOf("s2"), "utf8"));
  assert.equal(state.project, "/dev/y");
  assert.equal(state.agent, "RedOwl");
});

test("a session that never registered sends nothing", macOnly, async () => {
  const { calls, run, stateOf } = await setup();
  assert.equal(run(edit).status, 0);
  await quiet();
  assert.equal(calls.length, 0);
  assert.ok(!existsSync(stateOf("s1")));
});

test("bad input never fails the session or writes outside its folder", macOnly, async () => {
  const { home, run } = await setup();
  for (const input of ["", "not json", "[]", { session_id: "s1" }, { session_id: 5 }, { ...registration(), tool_response: [] }, { ...registration(), tool_response: "oops" }, registration("../../evil")]) {
    const out = run(input);
    assert.equal(out.status, 0, JSON.stringify(input));
    assert.equal(out.stdout + out.stderr, "", JSON.stringify(input));
  }
  assert.ok(!existsSync(join(home, "evil.json")));
  assert.ok(!existsSync(join(home, ".agenthq/evil.json")));
});

test("Agent Mail being down stays quiet, and old sessions get cleaned up", macOnly, async () => {
  const { home, run, stateOf } = await setup();
  writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { "mcp-agent-mail": { url: "http://127.0.0.1:9/mcp/", headers: {} } } }));
  run(registration("old"));
  const long = Date.now() / 1000 - 8 * 24 * 60 * 60;
  utimesSync(stateOf("old"), long, long);
  mkdirSync(join(home, ".agenthq/heartbeat"), { recursive: true });
  writeFileSync(stateOf("s1"), JSON.stringify({ project: "/dev/x", agent: "BlueFox", last: 0 }));
  const out = run(edit);
  assert.equal(out.status, 0);
  assert.equal(out.stdout + out.stderr, "");
  run(registration("new"));
  assert.ok(!existsSync(stateOf("old")));
  assert.ok(existsSync(stateOf("new")));
});
