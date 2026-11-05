import type { Project } from "./gardens";

// What a guest's agent may do through /api/mcp. Agent Mail itself checks no identity: any caller can send as any agent, overwrite one by
// registering its name, or attach server files by path. So this is a list of what is allowed, down to each argument, and anything new stays out.
// `acting` is the argument naming the agent doing it, which has to be one of the guest's own.
const TOOLS: Record<string, { acting?: string; args: string[] }> = {
  macro_start_session: { args: ["program", "model", "task_description", "file_reservation_paths", "file_reservation_reason", "file_reservation_ttl_seconds", "inbox_limit"] },
  register_agent: { args: ["program", "model", "task_description"] },
  whois: { args: ["agent_name"] },
  list_agents: { args: ["active_within_days", "limit"] },
  send_message: { acting: "sender_name", args: ["to", "cc", "bcc", "subject", "body_md", "importance", "ack_required", "thread_id", "topic", "idempotency_key"] },
  reply_message: { acting: "sender_name", args: ["message_id", "body_md", "to", "cc", "bcc", "subject_prefix", "importance", "ack_required", "idempotency_key"] },
  fetch_inbox: { acting: "agent_name", args: ["limit", "include_bodies", "unread_only", "urgent_only", "since_ts", "topic", "ack_overdue_only", "mark_read"] },
  mark_message_read: { acting: "agent_name", args: ["message_id"] },
  acknowledge_message: { acting: "agent_name", args: ["message_id", "idempotency_key"] },
  search_messages: { args: ["query", "limit", "offset", "cursor", "thread_id", "sender_name", "since", "until"] },
  file_reservation_paths: { acting: "agent_name", args: ["paths", "exclusive", "ttl_seconds", "reason", "idempotency_key"] },
  release_file_reservations: { acting: "agent_name", args: ["paths", "file_reservation_ids"] },
  renew_file_reservations: { acting: "agent_name", args: ["paths", "file_reservation_ids", "extend_seconds"] },
  check_file_reservation_conflicts: { acting: "agent_name", args: ["paths"] },
};

// These make a new agent. Agent Mail picks the name, so a guest can't take over someone else's.
const CREATES = new Set(["macro_start_session", "register_agent"]);
const SENDS = new Set(["send_message", "reply_message"]);
const keyArg = (tool: string) => (tool === "macro_start_session" ? "human_key" : "project_key");
const allowedArgs = (tool: string) => [keyArg(tool), ...(TOOLS[tool].acting ? [TOOLS[tool].acting!] : []), ...TOOLS[tool].args];
const PLAIN_NAME = /^[A-Za-z0-9_-]{1,64}$/;

// The task with the guest's name as its only owner tag, so their agent shows as theirs whatever tool it runs in and can't claim to be someone else's.
// First, because the first tag counts and a long task may get cut off. No brackets in the rest, because stripping tags alone leaves "(Jo(Johan)han)" as a new one.
export function ownedTask(task: unknown, name: string) {
  const text = typeof task === "string" ? task.replace(/[()]/g, "").trim() : "";
  return `(${name}) ${text}`.trim();
}

// Upper bounds for numbers a guest sets. Anything else in these arguments is dropped.
const MAX_NUMBER: Record<string, number> = { limit: 200, inbox_limit: 200, ttl_seconds: 3600, file_reservation_ttl_seconds: 3600, extend_seconds: 3600 };
const RESERVES = ["paths", "file_reservation_paths"];
const MAX_PATHS = 20;
const SPECIFIC_PATH = /^\.?[A-Za-z0-9_-][A-Za-z0-9._-]*(\/|$)/;

export type GuardedCall = { args: Record<string, unknown>; garden: Project; acting: string | null; creates: boolean; sends: boolean };

// The call to make for a guest, built only from what is allowed, or the reason it is refused. The reason goes to the agent, so it says what to do instead.
export function guardCall(tool: unknown, input: unknown, guest: string, gardens: Project[]): GuardedCall | string {
  if (typeof tool !== "string" || !Object.hasOwn(TOOLS, tool)) return "Guests can't use this tool.";
  if (!input || typeof input !== "object" || Array.isArray(input)) return "Send the arguments as an object.";
  const raw = input as Record<string, unknown>;
  const key = raw[keyArg(tool)];
  const garden = gardens.find((g) => g.slug === key || g.human_key === key);
  if (!garden) return `Set ${keyArg(tool)} to one of: ${gardens.map((g) => g.slug).join(", ")}`;
  const { acting } = TOOLS[tool];
  if (acting && (typeof raw[acting] !== "string" || !PLAIN_NAME.test(raw[acting] as string))) return `Set ${acting} to your agent's name.`;
  // Plain names only: Agent Mail also reads addresses that reach other projects.
  for (const list of ["to", "cc", "bcc"]) {
    const names = raw[list];
    if (names === undefined) continue;
    if (!Array.isArray(names) || names.some((n) => typeof n !== "string" || !PLAIN_NAME.test(n))) return `${list} must be a list of agent names in this project.`;
  }
  // Reserving everything would stop every other agent in the garden from editing, so a path starts with a real folder or file. And a few at a time, or one call could write thousands.
  for (const list of RESERVES) {
    const paths = raw[list];
    if (paths === undefined) continue;
    if (!Array.isArray(paths) || paths.length > MAX_PATHS || paths.some((p) => typeof p !== "string" || p.length > 200 || !SPECIFIC_PATH.test(p))) return `${list} must be a list of at most ${MAX_PATHS} specific paths, starting with a folder or file name.`;
  }
  const args: Record<string, unknown> = { [keyArg(tool)]: tool === "macro_start_session" ? garden.human_key : garden.slug };
  for (const name of allowedArgs(tool).slice(1)) {
    const value = raw[name];
    if (value === undefined) continue;
    if (name in MAX_NUMBER) {
      if (typeof value === "number" && value > 0) args[name] = Math.min(value, MAX_NUMBER[name]);
    } else args[name] = value;
  }
  // Agent Mail reads local files named in image links unless told not to.
  if (SENDS.has(tool)) args.convert_images = false;
  // Agents obey messages, so they must see it comes from a guest, and the guest can't leave that out. Same wording as /api/send.
  if (SENDS.has(tool) && typeof raw.body_md === "string") args.body_md = `From ${guest}, an invited guest and not the owner:\n\n${raw.body_md}`;
  const creates = CREATES.has(tool);
  if (creates) args.task_description = ownedTask(raw.task_description, guest);
  return { args, garden, acting: acting ? (raw[acting] as string) : null, creates, sends: SENDS.has(tool) };
}

type Tool = { name: string; inputSchema?: { properties?: Record<string, unknown>; required?: string[] } };

// The tool list a guest's agent sees: only what it may call, and only the arguments that get through.
export function guestTools(tools: Tool[]) {
  return tools
    .filter((t) => Object.hasOwn(TOOLS, t.name))
    .map((t) => {
      const keep = allowedArgs(t.name);
      const properties = Object.fromEntries(Object.entries(t.inputSchema?.properties ?? {}).filter(([k]) => keep.includes(k)));
      return { ...t, inputSchema: { ...t.inputSchema, properties, required: (t.inputSchema?.required ?? []).filter((k) => keep.includes(k)) } };
    });
}

// The name Agent Mail gave a new agent, from the text it answered with.
export function createdAgent(tool: string, text: string): string | null {
  try {
    const out = JSON.parse(text) as { name?: unknown; agent?: { name?: unknown } };
    const name = tool === "macro_start_session" ? out.agent?.name : out.name;
    return typeof name === "string" ? name : null;
  } catch {
    return null;
  }
}
