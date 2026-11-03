import { canPlay, inviteToken, kickKey, readerOf, refuse } from "@/lib/auth";
import { isOwner } from "@/lib/owner";
import { gardenOf } from "@/lib/state";
import { checkIn, cleanName, isKicked, kick, KICK_MS, prune, toPlayer, type Player } from "@/lib/presence";
import { redis } from "@/lib/talk";

// Positions change every second: never prerender or cache.
export const dynamic = "force-dynamic";

// Each garden has its own players. Only real gardens get a room, so made-up names cannot fill memory or starve the home garden.
// shortcut: per-instance memory, players may flicker if Vercel runs two instances; move to a shared store if that happens.
const rooms = new Map<string, Map<string, Player>>();
// shortcut: per-instance too, so a kick can miss a second instance and is forgotten on restart; same shared store fixes it.
const kicked = new Map<string, number>();

// The players of the requested garden, or the response refusing it: other gardens need the password here too.
async function roomOf(req: Request, now: number) {
  for (const [slug, players] of rooms) if (!prune(players, now).length) rooms.delete(slug);
  const garden = await gardenOf(req).catch((e: Error) => Response.json({ error: e.message }, { status: 502 }));
  if (garden instanceof Response) return garden;
  const room = rooms.get(garden.slug) ?? new Map<string, Player>();
  rooms.set(garden.slug, room);
  return room;
}

// Watchers: everyone online.
export async function GET(req: Request) {
  const reader = await readerOf(req);
  if (reader instanceof Response) return reader;
  const now = Date.now();
  const room = await roomOf(req, now);
  return room instanceof Response ? room : Response.json({ players: prune(room, now) });
}

// Players: record where I am, get everyone online back.
export async function POST(req: Request) {
  const now = Date.now();
  const me = toPlayer(await req.json().catch(() => null), now);
  if (!me) return Response.json({ error: "Send a name and a position." }, { status: 400 });
  if (isKicked(kicked, me.name, now)) return Response.json({ error: "You were kicked.", kicked: true }, { status: 403 });
  if (!process.env.HQ_PASSWORD) return Response.json({ error: "Playing is off: HQ_PASSWORD is not set.", denied: true }, { status: 503 });
  // An invite needs no lockout, it cannot be guessed. Anything else is a password, and counts like one.
  if (!canPlay(me.name, null, req.headers.get("x-hq-invite"))) {
    const refused = await refuse(req, req.headers.get("x-hq-password"));
    if (refused?.status === 401) return Response.json({ error: "Wrong password or invite.", denied: true }, { status: 403 });
    if (refused) return refused;
  }
  const room = await roomOf(req, now);
  return room instanceof Response ? room : Response.json({ players: checkIn(room, me, now) });
}

// Admins: the token for someone's invite link, behind HQ_PASSWORD.
export async function PUT(req: Request) {
  const { password, name } = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (!process.env.HQ_PASSWORD) return Response.json({ error: "Inviting is off: HQ_PASSWORD is not set." }, { status: 503 });
  const refused = await refuse(req, password);
  if (refused) return refused;
  const clean = typeof name === "string" ? cleanName(name) : "";
  if (!clean || clean === "watch" || isOwner(clean)) return Response.json({ error: "Say who to invite." }, { status: 400 });
  return Response.json({ name: clean, token: inviteToken(clean) });
}

// Admins: kick a player from every garden, behind HQ_PASSWORD.
export async function DELETE(req: Request) {
  const { password, name } = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (!process.env.HQ_PASSWORD) return Response.json({ error: "Kicking is off: HQ_PASSWORD is not set." }, { status: 503 });
  const refused = await refuse(req, password);
  if (refused) return refused;
  const clean = typeof name === "string" ? cleanName(name) : "";
  if (!clean) return Response.json({ error: "Say who to kick." }, { status: 400 });
  const now = Date.now();
  kick(rooms.values(), kicked, clean, now);
  // What stops an invite from reading the board too; the map above only covers this instance's players.
  const stored = await redis([["SET", kickKey(clean), 1, "EX", KICK_MS / 1000]]).then(() => true, () => false);
  if (!stored) return Response.json({ error: "Off the map, but their invite can still read the board. Try again." }, { status: 502 });
  return Response.json({ ok: true });
}
