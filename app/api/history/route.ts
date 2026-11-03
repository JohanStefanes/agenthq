import { publicHistory } from "@/lib/redact";
import { gardenOf, getCachedHistory, viewOf } from "@/lib/state";

// Never prerender: the data lives behind the tunnel and changes every few seconds.
export const dynamic = "force-dynamic";

// The day's messages for the replay; only fetched when someone presses replay.
export async function GET(req: Request) {
  try {
    const garden = await gardenOf(req);
    if (garden instanceof Response) return garden;
    const view = await viewOf(req, garden);
    if (view instanceof Response) return view;
    const past = await getCachedHistory(garden);
    return Response.json(view === "full" ? past : publicHistory(past));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
