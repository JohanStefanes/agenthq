import { getCachedState } from "@/lib/state";

// Never prerender: the data lives behind the tunnel and changes every few seconds.
export const dynamic = "force-dynamic";

// The live board, polled by every open tab. 502 tells the client the tunnel or Agent Mail is down.
export async function GET() {
  try {
    return Response.json(await getCachedState());
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
