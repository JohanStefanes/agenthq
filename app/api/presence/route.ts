import { checkIn, prune, toPlayer, type Player } from "@/lib/presence";

// Positions change every second: never prerender or cache.
export const dynamic = "force-dynamic";

// shortcut: per-instance memory, players may flicker if Vercel runs two instances; move to a shared store if that happens.
const players = new Map<string, Player>();

// Watchers: everyone online.
export function GET() {
  return Response.json({ players: prune(players, Date.now()) });
}

// Players: record where I am, get everyone online back.
export async function POST(req: Request) {
  const now = Date.now();
  const me = toPlayer(await req.json().catch(() => null), now);
  if (!me) return Response.json({ error: "Send a name and a position." }, { status: 400 });
  return Response.json({ players: checkIn(players, me, now) });
}
