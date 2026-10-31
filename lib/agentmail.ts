// Read-only client for the Agent Mail server, reached through a tunnel to Johan's Mac.
const BASE = process.env.AGENT_MAIL_URL!;
const TOKEN = process.env.AGENT_MAIL_TOKEN!;
const PROJECT = process.env.AGENT_MAIL_PROJECT ?? "/Users/kollers/Documents/dev/baselHack26-t3";
const SLUG = PROJECT.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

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
};
export type Reservation = { agent: string; path_pattern: string; reason: string; expires_ts: string };
export type Message = {
  id: number;
  subject: string;
  excerpt: string;
  created_ts: string;
  sender: string;
  recipient_names: string[];
  project_slug: string;
};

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
  return method === "tools/call" ? body.result.content[0].text : body.result.contents[0].text;
}

export async function getAgents(): Promise<Agent[]> {
  return JSON.parse(await rpc("tools/call", { name: "list_agents", arguments: { project_key: PROJECT, limit: 50 } }));
}

export async function getReservations(): Promise<Reservation[]> {
  return JSON.parse(await rpc("resources/read", { uri: `resource://file_reservations/${SLUG}?active_only=true` }));
}

export async function getMessages(): Promise<Message[]> {
  const res = await fetch(`${BASE}/mail/api/unified-inbox`, { headers, cache: "no-store" });
  if (!res.ok) throw new Error(`Agent Mail inbox: HTTP ${res.status}`);
  const { messages } = (await res.json()) as { messages: Message[] };
  return messages.filter((m) => m.project_slug === SLUG).slice(0, 30);
}
