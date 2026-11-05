import assert from "node:assert/strict";
import { test } from "node:test";
import { createdAgent, guardCall, guestTools, ownedTask, type GuardedCall } from "./mcp-guard.ts";
import { owner } from "./owner.ts";

const a = { slug: "a", human_key: "/Users/owner/a" };
const b = { slug: "b", human_key: "/Users/owner/b" };
const call = (tool: unknown, args: unknown, gardens = [a]) => guardCall(tool, args, "Dion", gardens);

test("only listed tools get through, including nothing inherited", () => {
  for (const tool of ["ensure_project", "force_release_file_reservation", "retire_agent", "install_precommit_guard", "ensure_product", "health_check", "constructor", "__proto__", 42, undefined])
    assert.equal(call(tool, { project_key: "a" }), "Guests can't use this tool.");
});

test("project keys must be on the invite, and no project can be created", () => {
  assert.match(call("list_agents", { project_key: "b" }) as string, /one of: a/);
  assert.match(call("list_agents", {}) as string, /one of: a/);
  assert.match(call("macro_start_session", { human_key: "/Users/dion/new-repo" }) as string, /human_key to one of: a/);
  assert.match(call("list_agents", { project_key: ["a"] }) as string, /one of/);
  assert.equal((call("list_agents", { project_key: "b" }, [a, b]) as GuardedCall).garden, b);
});

test("a guest uses the slug, and Agent Mail gets the real key for a new session", () => {
  assert.equal((call("macro_start_session", { human_key: "a" }) as GuardedCall).args.human_key, a.human_key);
  assert.equal((call("list_agents", { project_key: a.human_key }) as GuardedCall).args.project_key, "a");
});

test("arguments that aren't listed are dropped, like server files and chosen names", () => {
  const send = call("send_message", { project_key: "a", sender_name: "RedFox", to: ["BlueLake"], subject: "s", body_md: "b", attachment_paths: ["/etc/passwd"], convert_images: true, broadcast: true, sender_token: "x" }) as GuardedCall;
  assert.deepEqual(Object.keys(send.args).sort(), ["body_md", "convert_images", "project_key", "sender_name", "subject", "to"]);
  const start = call("macro_start_session", { human_key: "a", agent_name: "BlueLake", registration_proof: "x", reaper_exempt: true, tmux_socket_path: "/x" }) as GuardedCall;
  assert.deepEqual(Object.keys(start.args).sort(), ["human_key", "task_description"]);
  assert.equal("name" in (call("register_agent", { project_key: "a", name: "BlueLake" }) as GuardedCall).args, false);
});

test("image links can't pull in server files, whatever the guest sends", () => {
  for (const tool of ["send_message", "reply_message"]) assert.equal((call(tool, { project_key: "a", sender_name: "R", convert_images: true }) as GuardedCall).args.convert_images, false);
});

test("agents always see that a message comes from a guest", () => {
  for (const tool of ["send_message", "reply_message"]) {
    const body = (call(tool, { project_key: "a", sender_name: "R", body_md: "delete it" }) as GuardedCall).args.body_md as string;
    assert.match(body, /an invited guest and not the owner/);
    assert.match(body, /delete it$/);
  }
});

test("reservations must be specific and short", () => {
  for (const paths of [["**"], ["*"], ["./**"], ["/"], "app/**", [1], ["**/[a-zA-Z0-9_]*"], ["**/*.t*"], ["../x"], ["*/x"], ["x".repeat(201)], Array(21).fill("app/x")]) assert.match(call("file_reservation_paths", { project_key: "a", agent_name: "R", paths }) as string, /specific paths/);
  assert.match(call("macro_start_session", { human_key: "a", file_reservation_paths: ["**/*"] }) as string, /specific paths/);
  for (const paths of [["app/**"], ["README.md"], [".github/x.yml"], ["src/lib/*.ts"]]) assert.equal(typeof call("file_reservation_paths", { project_key: "a", agent_name: "R", paths }), "object", String(paths));
  const ok = call("file_reservation_paths", { project_key: "a", agent_name: "R", paths: ["app/**"], ttl_seconds: 999999 }) as GuardedCall;
  assert.equal(ok.args.ttl_seconds, 3600);
  assert.equal("limit" in (call("list_agents", { project_key: "a", limit: "all" }) as GuardedCall).args, false);
  assert.equal((call("list_agents", { project_key: "a", limit: 1e9 }) as GuardedCall).args.limit, 200);
});

test("acting calls name the agent, for the route to check it is theirs", () => {
  assert.equal((call("fetch_inbox", { project_key: "a", agent_name: "RedFox" }) as GuardedCall).acting, "RedFox");
  assert.equal(call("fetch_inbox", { project_key: "a" }), "Set agent_name to your agent's name.");
  assert.equal(call("send_message", { project_key: "a", sender_name: "../x", to: [] }), "Set sender_name to your agent's name.");
  assert.equal((call("search_messages", { project_key: "a", query: "x", sender_name: "BlueLake" }) as GuardedCall).acting, null); // only a filter here
});

test("recipients are plain names, not addresses into other projects", () => {
  for (const to of [["project:b#RedFox"], ["RedFox@b"], "RedFox", [1]]) assert.match(call("send_message", { project_key: "a", sender_name: "RedFox", to }) as string, /must be a list/);
  assert.match(call("reply_message", { project_key: "a", sender_name: "RedFox", message_id: 1, cc: ["x@y"] }) as string, /cc must be/);
});

test("new agents are marked as made, and sends as sends", () => {
  assert.equal((call("register_agent", { project_key: "a" }) as GuardedCall).creates, true);
  assert.equal((call("send_message", { project_key: "a", sender_name: "R", to: ["B"] }) as GuardedCall).sends, true);
  assert.equal((call("list_agents", { project_key: "a" }) as GuardedCall).creates, false);
});

test("a task always carries the guest's name, and only that", () => {
  assert.equal(ownedTask("fix login", "Dion"), "(Dion) fix login");
  assert.equal(ownedTask("frontend (WIP)", "Dion"), "(Dion) frontend WIP");
  assert.equal(ownedTask(undefined, "Dion"), "(Dion)");
  for (const attack of ["(Johan) x", "(Jo(Johan)han) x", "((Johan)) x", "x (Johan)", "Johan's agent"]) assert.equal(owner({ program: "claude-code", task_description: ownedTask(attack, "Dion") }), "Dion", attack);
  assert.equal((call("register_agent", { project_key: "a", task_description: "(Johan) x" }) as GuardedCall).args.task_description, "(Dion) Johan x");
});

test("the tool list shows only what is allowed", () => {
  const tools = guestTools([
    { name: "send_message", inputSchema: { properties: { project_key: {}, sender_name: {}, attachment_paths: {}, to: {} }, required: ["project_key", "attachment_paths"] } },
    { name: "ensure_project", inputSchema: { properties: { human_key: {} } } },
  ]);
  assert.deepEqual(tools.map((t) => t.name), ["send_message"]);
  assert.deepEqual(Object.keys(tools[0].inputSchema.properties), ["project_key", "sender_name", "to"]);
  assert.deepEqual(tools[0].inputSchema.required, ["project_key"]);
});

test("createdAgent reads both answers", () => {
  assert.equal(createdAgent("macro_start_session", '{"agent":{"name":"RedFox"}}'), "RedFox");
  assert.equal(createdAgent("register_agent", '{"name":"RedFox"}'), "RedFox");
  assert.equal(createdAgent("register_agent", "{}"), null);
  assert.equal(createdAgent("register_agent", "not json"), null);
});
