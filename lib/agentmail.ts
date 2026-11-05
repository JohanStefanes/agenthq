import type { Project } from "./gardens";

// Client for the Agent Mail server, reached through a tunnel to Johan's Mac.
const BASE = process.env.AGENT_MAIL_URL!;
const TOKEN = process.env.AGENT_MAIL_TOKEN!;
// A hung tunnel must not stall the board; the history is big, so it gets longer.
const TIMEOUT_MS = 10_000;
const HISTORY_TIMEOUT_MS = 30_000;
const PROJECT = process.env.AGENT_MAIL_PROJECT ?? "/Users/kollers/Documents/dev/baselHack26-t3";
// The garden the board opens on.
export const HOME: Project = { human_key: PROJECT, slug: PROJECT.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") };

// Bearer auth for every call; the ngrok header is harmless on Cloudflare and kept for switching back.
const headers = {
  Authorization: `Bearer ${TOKEN}`,
  "Content-Type": "application/json",
  Accept: "application/json",
  "ngrok-skip-browser-warning": "1",
};

// fetch only says "fetch failed" when the tunnel or the server is down, which tells nobody what to fix.
function reach(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, init).catch(() => {
    throw new Error("Agent Mail is unreachable: its server or the tunnel to it is down.");
  });
}

export type Agent = {
  name: string;
  program: string;
  model: string;
  task_description: string;
  last_active_ts: string;
  inception_ts: string;
};
export type Message = {
  id: number;
  subject: string;
  excerpt: string;
  body_md: string;
  created_ts: string;
  sender: string;
  recipient_names: string[];
  project_slug: string;
};

// One MCP tool call over JSON-RPC; returns the tool's text result (usually JSON).
async function rpc(method: string, params: object): Promise<string> {
  const res = await reach(`${BASE}/mcp/`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Agent Mail ${method}: HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Agent Mail ${method}: ${body.error.message}`);
  return body.result.content[0].text;
}

// One JSON-RPC call passed on as it is, for /api/mcp, which checks it first. Null for a notification, which gets no answer.
export async function forwardMcp(call: object): Promise<unknown> {
  const res = await reach(`${BASE}/mcp/`, { method: "POST", headers, body: JSON.stringify(call), cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 202) return null;
  if (!res.ok) throw new Error(`Agent Mail: HTTP ${res.status}`);
  return res.json();
}

// Every agent ever registered in the project, with its last activity time.
export async function getAgents(project: Project): Promise<Agent[]> {
  return JSON.parse(await rpc("tools/call", { name: "list_agents", arguments: { project_key: project.human_key, limit: 50 } }));
}

// Only the newest messages: the full inbox is ~1 MB and would eat the tunnel's bandwidth on every poll.
// shortcut: the inbox spans all gardens, so a quiet one can drop out behind busy ones; use a per-project endpoint if that happens.
export async function getInbox(): Promise<Message[]> {
  const res = await reach(`${BASE}/mail/api/unified-inbox?limit=150`, { headers, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Agent Mail inbox: HTTP ${res.status}`);
  return ((await res.json()) as { messages: Message[] }).messages;
}

export const inboxOf = (inbox: Message[], project: Project) => inbox.filter((m) => m.project_slug === project.slug).slice(0, 30);

export async function getMessages(project: Project): Promise<Message[]> {
  return inboxOf(await getInbox(), project);
}

// Creates the project if it is new; safe to repeat. Anything but a project back means Agent Mail refused the path.
export async function ensureProject(path: string): Promise<Project> {
  const text = await rpc("tools/call", { name: "ensure_project", arguments: { human_key: path } });
  let project: Project | undefined;
  try {
    project = JSON.parse(text);
  } catch {}
  if (typeof project?.slug !== "string") throw new Error(`Agent Mail refused it: ${text.slice(0, 200)}`);
  return project;
}

// Every project agents registered, as an MCP resource. Each one is a garden.
export async function getProjects(): Promise<Project[]> {
  const res = await reach(`${BASE}/mcp/`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: "resource://projects" } }),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Agent Mail projects: HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Agent Mail projects: ${body.error.message}`);
  return JSON.parse(body.result.contents[0].text);
}

// A file lock an agent took with file_reservation_paths before editing.
export type Reservation = { agent: string; path_pattern: string; reason: string; expires_ts: string; stale: boolean };

// Active (unreleased, unexpired) reservations, read as an MCP resource rather than a tool.
export async function getReservations(project: Project): Promise<Reservation[]> {
  const res = await reach(`${BASE}/mcp/`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: `resource://file_reservations/${project.slug}?active_only=true` } }),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Agent Mail reservations: HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Agent Mail reservations: ${body.error.message}`);
  return JSON.parse(body.result.contents[0].text);
}

// The whole recent day, for the replay. Big (~1 MB), so only fetched on demand and cached by the caller.
export async function getHistory(project: Project): Promise<Message[]> {
  const res = await reach(`${BASE}/mail/api/unified-inbox?limit=400`, { headers, cache: "no-store", signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Agent Mail inbox: HTTP ${res.status}`);
  const { messages } = (await res.json()) as { messages: Message[] };
  return messages.filter((m) => m.project_slug === project.slug);
}

// Same endpoint as the "Send as Human Overseer" form in the Agent Mail web UI: agents pause and answer it first.
export async function sendAsOverseer(project: Project, to: string, subject: string, body: string) {
  const res = await reach(`${BASE}/mail/${project.slug}/overseer/send`, {
    method: "POST",
    headers,
    body: JSON.stringify({ intent: "human_overseer_send", recipients: [to], subject, reason: "", body_md: body, thread_id: null, confirm_multiple: false }),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Agent Mail send: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
}
