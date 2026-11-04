import { readerOf } from "@/lib/auth";
import { publicHistory } from "@/lib/redact";
import { gardenOf, getCachedHistory, viewOf } from "@/lib/state";

// Never prerender: the data lives behind the tunnel and changes every few seconds.
export const dynamic = "force-dynamic";

// The day's messages for the replay; only fetched when someone presses replay.
export async function GET(req: Request) {
  try {
    const reader = await readerOf(req);
    if (reader instanceof Response) return reader;
    const garden = await gardenOf(req, reader);
    if (garden instanceof Response) return garden;
    const past = await getCachedHistory(garden);
    return Response.json(viewOf(reader) === "full" ? past : publicHistory(past));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
