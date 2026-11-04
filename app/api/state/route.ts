import { readerOf } from "@/lib/auth";
import { publicState } from "@/lib/redact";
import { gardenOf, getCachedState, viewOf } from "@/lib/state";

// Never prerender: the data lives behind the tunnel and changes every few seconds.
export const dynamic = "force-dynamic";

// The live board, polled by every open tab. 502 tells the client the tunnel or Agent Mail is down.
export async function GET(req: Request) {
  try {
    const reader = await readerOf(req);
    if (reader instanceof Response) return reader;
    const garden = await gardenOf(req, reader);
    if (garden instanceof Response) return garden;
    const state = await getCachedState(garden);
    // The role comes along so a tab sees a changed invite without reloading.
    return Response.json({ ...(viewOf(reader) === "full" ? state : publicState(state)), role: reader === "full" ? "owner" : reader.role });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
