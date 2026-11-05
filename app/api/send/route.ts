import { getAgents, sendAsOverseer } from "@/lib/agentmail";
import { ipOf, memberOf, throttled } from "@/lib/auth";
import { OWNER } from "@/lib/owner";
import { gardenOf } from "@/lib/state";
import { redis } from "@/lib/talk";

// Never prerender or cache: every call sends a message.
export const dynamic = "force-dynamic";

// Sends a message to one agent as the Human Overseer, for the password holder and guests invited to join in that garden.
export async function POST(req: Request) {
  const { to, subject, body, password, garden } = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!process.env.HQ_PASSWORD) return Response.json({ error: "Sending is off: HQ_PASSWORD is not set." }, { status: 503 });
  const member = await memberOf(req, password);
  if (member instanceof Response) return member;
  if (typeof to !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(to)) return Response.json({ error: "Pick an agent." }, { status: 400 });
  if (typeof subject !== "string" || !subject.trim() || subject.length > 200) return Response.json({ error: "Write a subject (max 200)." }, { status: 400 });
  if (typeof body !== "string" || body.length > 4000) return Response.json({ error: "Message too long (max 4000)." }, { status: 400 });
  const tooFast = await throttled(member, "send");
  if (tooFast) return tooFast;
  try {
    const project = await gardenOf(req, member, typeof garden === "string" ? garden : null);
    if (project instanceof Response) return project;
    // shortcut: only the 50 most recently active agents, the same ones the board shows; page through them if an older one must be reachable.
    if (!(await getAgents(project)).some((a) => a.name === to)) return Response.json({ error: "No such agent in this garden." }, { status: 404 });
    // Agents obey these messages, so there is a record first, and a guest's name in the subject and body that the guest can't leave out.
    const title = member === "full" ? subject.trim() : `[${member.name}] ${subject.trim()}`;
    const entry = JSON.stringify({ ts: new Date().toISOString(), ip: ipOf(req), by: member === "full" ? OWNER : member.name, garden: project.slug, to, subject: title });
    // Guests get their own log, so their messages can't push out the owner's.
    const log = member === "full" ? "overseer-log" : "guest-overseer-log";
    await redis([["LPUSH", log, entry], ["LTRIM", log, 0, 999]]);
    await sendAsOverseer(project, to, title, member === "full" ? body.trim() : `From ${member.name}, an invited guest and not the owner:\n\n${body.trim()}`);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("send:", e);
    // Agent Mail's own error text is only for the owner.
    return Response.json({ error: member === "full" ? (e as Error).message : "Agent Mail is unavailable, try again soon." }, { status: 502 });
  }
}
