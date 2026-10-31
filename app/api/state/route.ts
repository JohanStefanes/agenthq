import { getState } from "@/lib/state";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(await getState());
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
