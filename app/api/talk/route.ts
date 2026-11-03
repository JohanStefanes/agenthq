import { passwordOk } from "@/lib/auth";
import { cleanName } from "@/lib/presence";
import { addTalk, recentTalks, toTalk } from "@/lib/talk";

// Never prerender or cache: messages arrive all the time.
export const dynamic = "force-dynamic";

// The team chat, behind HQ_PASSWORD. With text it sends a message, without it returns the latest ones.
// Always a POST, so the password stays in the body as it does for /api/send.
// shortcut: everyone shares one password, so the sender's name is taken on trust; give each person a login if that ever matters.
export async function POST(req: Request) {
  const { password, name, text } = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!process.env.HQ_PASSWORD) return Response.json({ error: "Chat is off: HQ_PASSWORD is not set." }, { status: 503 });
  if (!passwordOk(password)) return Response.json({ error: "Wrong password." }, { status: 401 });
  try {
    if (text === undefined) return Response.json({ talks: await recentTalks() });
    const talk = toTalk(typeof name === "string" ? cleanName(name) : "", text, Date.now(), crypto.randomUUID());
    if (!talk) return Response.json({ error: "Pick a player and write something (max 1000)." }, { status: 400 });
    await addTalk(talk);
    return Response.json({ talk });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
