import { memberOf, throttled } from "@/lib/auth";
import { cleanName } from "@/lib/presence";
import { gardenOf } from "@/lib/state";
import { addTalk, recentTalks, talksFor, toTalk } from "@/lib/talk";

// Never prerender or cache: messages arrive all the time.
export const dynamic = "force-dynamic";

// Each garden's team chat, for the password holder and guests invited to join there. With text it sends a message, without it returns the latest ones.
// Always a POST, so the password stays in the body as it does for /api/send.
// A guest always writes under the invited name; only the password holder's name is taken on trust.
export async function POST(req: Request) {
  const { password, name, text, garden } = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!process.env.HQ_PASSWORD) return Response.json({ error: "Chat is off: HQ_PASSWORD is not set." }, { status: 503 });
  const member = await memberOf(req, password);
  if (member instanceof Response) return member;
  try {
    const project = await gardenOf(req, member, typeof garden === "string" ? garden : null);
    if (project instanceof Response) return project;
    if (text === undefined) return Response.json({ talks: talksFor(await recentTalks(), project.slug, member === "full") });
    const tooFast = await throttled(member, "talk");
    if (tooFast) return tooFast;
    const talk = toTalk(member !== "full" ? member.name : typeof name === "string" ? cleanName(name) : "", text, Date.now(), crypto.randomUUID(), project.slug);
    if (!talk) return Response.json({ error: "Pick a player and write something (max 1000)." }, { status: 400 });
    await addTalk(talk);
    return Response.json({ talk });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
