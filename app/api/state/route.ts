import { publicState } from "@/lib/redact";
import { gardenOf, getCachedState, viewOf } from "@/lib/state";

// Never prerender: the data lives behind the tunnel and changes every few seconds.
export const dynamic = "force-dynamic";

// The live board, polled by every open tab. 502 tells the client the tunnel or Agent Mail is down.
export async function GET(req: Request) {
  try {
    const garden = await gardenOf(req);
    if (garden instanceof Response) return garden;
    const view = await viewOf(req, garden);
    if (view instanceof Response) return view;
    const state = await getCachedState(garden);
    return Response.json(view === "full" ? state : publicState(state));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
