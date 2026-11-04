import { forwardMcp, HOME } from "@/lib/agentmail";
import { agentOf, throttled } from "@/lib/auth";
import { addAgent, countAgents, ownsAgent } from "@/lib/invites";
import { createdAgent, guardCall, guestTools } from "@/lib/mcp-guard";
import { getCachedProjects } from "@/lib/state";

// Never prerender or cache: every call is live.
export const dynamic = "force-dynamic";

const MAX_BODY = 1_000_000;
const MAX_CALLS = 120;
const MAX_NEW_AGENTS = 10;
// In all, or one guest could push everyone else's agents off the board. A new link starts the count again.
const MAX_AGENTS = 100;

const answer = (id: unknown, result: unknown) => Response.json({ jsonrpc: "2.0", id: id ?? null, result });
const failure = (id: unknown, code: number, message: string, status = 200) => Response.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status });
// Tool errors go back as a result, so the agent reads them and can correct itself.
const refusal = (id: unknown, text: string) => answer(id, { isError: true, content: [{ type: "text", text }] });

// Agent Mail for a guest's agent, behind their agent key. It holds the master token, so the guest never needs it and this URL stays the same when the tunnel changes.
export async function POST(req: Request) {
  const guest = await agentOf(req);
  if (guest instanceof Response) return guest;
  const body = await req.text().catch(() => "");
  if (body.length > MAX_BODY) return failure(null, -32600, "Too large.", 413);
  let msg = null;
  try {
    msg = JSON.parse(body);
  } catch {} // handled as not being a call, right below
  // One call per request: a batch could carry things past the checks below.
  if (!msg || typeof msg !== "object" || Array.isArray(msg) || typeof msg.method !== "string") return failure(msg?.id, -32600, "Send one JSON-RPC call.", 400);
  const { id, method, params } = msg as { id?: unknown; method: string; params?: { name?: unknown; arguments?: unknown } };
  const tooFast = await throttled(guest, "mcp", undefined, MAX_CALLS);
  if (tooFast) return tooFast;

  try {
    if (method === "initialize" || method === "ping" || method.startsWith("notifications/")) {
      const out = await forwardMcp({ jsonrpc: "2.0", id, method, params });
      return out === null ? new Response(null, { status: 202 }) : Response.json(out);
    }
    if (method === "resources/list") return answer(id, { resources: [] });
    if (method === "resources/templates/list") return answer(id, { resourceTemplates: [] });
    if (method === "prompts/list") return answer(id, { prompts: [] });
    if (method === "tools/list") {
      const out = (await forwardMcp({ jsonrpc: "2.0", id, method })) as { result?: { tools?: Parameters<typeof guestTools>[0] } };
      if (!out?.result?.tools) return failure(id, -32000, "Agent Mail is unavailable, try again soon.", 502);
      return answer(id, { tools: guestTools(out.result.tools) });
    }
    if (method !== "tools/call") return failure(id, -32601, "Guests can't use this method.");

    const projects = await getCachedProjects();
    const gardens = [HOME, ...projects.filter((p) => p.slug !== HOME.slug)].filter((p) => guest.gardens.includes(p.slug));
    const call = guardCall(params?.name, params?.arguments, guest.name, gardens);
    if (typeof call === "string") return refusal(id, call);
    if (call.acting && !(await ownsAgent(guest.name, call.garden.slug, call.acting))) return refusal(id, `${call.acting} is not one of your agents. Start with macro_start_session and use the name it gives you.`);
    const limited = (call.sends && (await throttled(guest, "send"))) || (call.creates && (await throttled(guest, "agent", undefined, MAX_NEW_AGENTS)));
    if (limited) return refusal(id, "Too many requests. Try again in a minute.");
    if (call.creates && (await countAgents(guest.name)) >= MAX_AGENTS) return refusal(id, "You have reached the limit of agents. Ask the owner for a new link.");

    const out = (await forwardMcp({ jsonrpc: "2.0", id, method, params: { name: params?.name, arguments: call.args } })) as { result?: { isError?: boolean; content?: { text?: string }[] } };
    if (call.creates && out?.result && !out.result.isError) {
      const agent = createdAgent(params?.name as string, out.result.content?.[0]?.text ?? "{}");
      if (agent) await addAgent(guest.name, call.garden.slug, agent);
    }
    return Response.json(out);
  } catch {
    return failure(id, -32000, "Agent Mail is unavailable, try again soon.", 502);
  }
}

// No server-to-client stream here: every answer comes back on its POST.
export const GET = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export const DELETE = GET;
