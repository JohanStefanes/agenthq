import { gardenOf, getCachedHistory } from "@/lib/state";

// Never prerender: the data lives behind the tunnel and changes every few seconds.
export const dynamic = "force-dynamic";

// The day's messages for the replay; only fetched when someone presses replay.
export async function GET(req: Request) {
  try {
    const garden = await gardenOf(req);
    return garden instanceof Response ? garden : Response.json(await getCachedHistory(garden));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
