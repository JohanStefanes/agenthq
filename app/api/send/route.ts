import { HOME, sendAsOverseer } from "@/lib/agentmail";
import { passwordOk } from "@/lib/auth";
import { openGarden } from "@/lib/gardens";
import { getCachedProjects } from "@/lib/state";

// Never prerender or cache: every call sends a message.
export const dynamic = "force-dynamic";

// Sends a message to one agent as the Human Overseer. The board is public, so this needs HQ_PASSWORD.
export async function POST(req: Request) {
  const { to, subject, body, password, garden } = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!process.env.HQ_PASSWORD) return Response.json({ error: "Sending is off: HQ_PASSWORD is not set." }, { status: 503 });
  if (!passwordOk(password)) return Response.json({ error: "Wrong password." }, { status: 401 });
  if (typeof to !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(to)) return Response.json({ error: "Pick an agent." }, { status: 400 });
  if (typeof subject !== "string" || !subject.trim() || subject.length > 200) return Response.json({ error: "Write a subject (max 200)." }, { status: 400 });
  if (typeof body !== "string" || body.length > 4000) return Response.json({ error: "Message too long (max 4000)." }, { status: 400 });
  try {
    const project = await openGarden(typeof garden === "string" ? garden : null, HOME, true, getCachedProjects);
    if (project === 401 || project === 404) return Response.json({ error: "No such garden." }, { status: 404 });
    await sendAsOverseer(project, to, subject.trim(), body.trim());
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
