import { getCachedHistory } from "@/lib/state";

// Never prerender: the data lives behind the tunnel and changes every few seconds.
export const dynamic = "force-dynamic";

// The day's messages for the replay; only fetched when someone presses replay.
export async function GET() {
  try {
    return Response.json(await getCachedHistory());
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
