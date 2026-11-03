import { gardenOf, getCachedState } from "@/lib/state";

// Never prerender: the data lives behind the tunnel and changes every few seconds.
export const dynamic = "force-dynamic";

// The live board, polled by every open tab. 502 tells the client the tunnel or Agent Mail is down.
export async function GET(req: Request) {
  try {
    const garden = await gardenOf(req);
    return garden instanceof Response ? garden : Response.json(await getCachedState(garden));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
