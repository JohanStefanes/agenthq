import { askerOf } from "@/lib/auth";
import { getCachedPulses } from "@/lib/state";

// Never prerender: this is live status.
export const dynamic = "force-dynamic";

// Each garden's status for the switcher: all of them for the password holder, a guest only the ones on their invite.
// Always a POST, so the password stays in the body.
export async function POST(req: Request) {
  const { password } = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const asker = await askerOf(req, password);
  if (asker instanceof Response) return asker;
  try {
    const pulses = await getCachedPulses();
    return Response.json({ pulses: asker === "full" ? pulses : Object.fromEntries(Object.entries(pulses).filter(([slug]) => asker.gardens.includes(slug))) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
