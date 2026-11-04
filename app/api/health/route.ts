import { getProjects } from "@/lib/agentmail";

// Never prerender or cache: this is the live answer.
export const dynamic = "force-dynamic";

const EVERY_MS = 15_000;
// The promise, so requests arriving during a check share it instead of each asking the tunnel.
let last = { at: 0, ok: Promise.resolve(false) };

// Whether this deployment reaches Agent Mail, for `hq watch`. Public, so it says yes or no and nothing else, and asks the tunnel at most this often per instance.
export async function GET() {
  const now = Date.now();
  if (now - last.at > EVERY_MS) last = { at: now, ok: getProjects().then(() => true, () => false) };
  const ok = await last.ok;
  return Response.json({ ok }, { status: ok ? 200 : 503 });
}
