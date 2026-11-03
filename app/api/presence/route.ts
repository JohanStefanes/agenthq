import { passwordOk } from "@/lib/auth";
import { checkIn, cleanName, isKicked, kick, prune, toPlayer, type Player } from "@/lib/presence";

// Positions change every second: never prerender or cache.
export const dynamic = "force-dynamic";

// shortcut: per-instance memory, players may flicker if Vercel runs two instances; move to a shared store if that happens.
const players = new Map<string, Player>();
// shortcut: per-instance too, so a kick can miss a second instance and is forgotten on restart; same shared store fixes it.
const kicked = new Map<string, number>();

// Watchers: everyone online.
export function GET() {
  return Response.json({ players: prune(players, Date.now()) });
}

// Players: record where I am, get everyone online back.
export async function POST(req: Request) {
  const now = Date.now();
  const me = toPlayer(await req.json().catch(() => null), now);
  if (!me) return Response.json({ error: "Send a name and a position." }, { status: 400 });
  if (isKicked(kicked, me.name, now)) return Response.json({ error: "You were kicked.", kicked: true }, { status: 403 });
  return Response.json({ players: checkIn(players, me, now) });
}

// Admins: kick a player, behind HQ_PASSWORD.
export async function DELETE(req: Request) {
  const { password, name } = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (!process.env.HQ_PASSWORD) return Response.json({ error: "Kicking is off: HQ_PASSWORD is not set." }, { status: 503 });
  if (!passwordOk(password)) return Response.json({ error: "Wrong password." }, { status: 401 });
  const clean = typeof name === "string" ? cleanName(name) : "";
  if (!clean) return Response.json({ error: "Say who to kick." }, { status: 400 });
  const now = Date.now();
  kick(players, kicked, clean, now);
  return Response.json({ players: prune(players, now) });
}
