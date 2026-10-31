// Read-only client for the Agent Mail server, reached through a tunnel to Johan's Mac.
const BASE = process.env.AGENT_MAIL_URL!;
const TOKEN = process.env.AGENT_MAIL_TOKEN!;
const PROJECT = process.env.AGENT_MAIL_PROJECT ?? "/Users/kollers/Documents/dev/baselHack26-t3";
const SLUG = PROJECT.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Bearer auth for every call; the ngrok header is harmless on Cloudflare and kept for switching back.
const headers = {
  Authorization: `Bearer ${TOKEN}`,
  "Content-Type": "application/json",
  Accept: "application/json",
  "ngrok-skip-browser-warning": "1",
};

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
  const res = await fetch(`${BASE}/mcp/`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Agent Mail ${method}: HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Agent Mail ${method}: ${body.error.message}`);
  return body.result.content[0].text;
}

// Every agent ever registered in the project, with its last activity time.
export async function getAgents(): Promise<Agent[]> {
  return JSON.parse(await rpc("tools/call", { name: "list_agents", arguments: { project_key: PROJECT, limit: 50 } }));
}

export async function getMessages(): Promise<Message[]> {
  // Only the newest messages: the full inbox is ~1 MB and would eat the tunnel's bandwidth on every poll.
  const res = await fetch(`${BASE}/mail/api/unified-inbox?limit=40`, { headers, cache: "no-store" });
  if (!res.ok) throw new Error(`Agent Mail inbox: HTTP ${res.status}`);
  const { messages } = (await res.json()) as { messages: Message[] };
  return messages.filter((m) => m.project_slug === SLUG).slice(0, 30);
}

// A file lock an agent took with file_reservation_paths before editing.
export type Reservation = { agent: string; path_pattern: string; reason: string; expires_ts: string; stale: boolean };

// Active (unreleased, unexpired) reservations, read as an MCP resource rather than a tool.
export async function getReservations(): Promise<Reservation[]> {
  const res = await fetch(`${BASE}/mcp/`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: `resource://file_reservations/${SLUG}?active_only=true` } }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Agent Mail reservations: HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Agent Mail reservations: ${body.error.message}`);
  return JSON.parse(body.result.contents[0].text);
}

// The whole recent day, for the replay. Big (~1 MB), so only fetched on demand and cached by the caller.
export async function getHistory(): Promise<Message[]> {
  const res = await fetch(`${BASE}/mail/api/unified-inbox?limit=400`, { headers, cache: "no-store" });
  if (!res.ok) throw new Error(`Agent Mail inbox: HTTP ${res.status}`);
  const { messages } = (await res.json()) as { messages: Message[] };
  return messages.filter((m) => m.project_slug === SLUG);
}

// Same endpoint as the "Send as Human Overseer" form in the Agent Mail web UI: agents pause and answer it first.
export async function sendAsOverseer(to: string, subject: string, body: string) {
  const res = await fetch(`${BASE}/mail/${SLUG}/overseer/send`, {
    method: "POST",
    headers,
    body: JSON.stringify({ intent: "human_overseer_send", recipients: [to], subject, reason: "", body_md: body, thread_id: null, confirm_multiple: false }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Agent Mail send: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
}
