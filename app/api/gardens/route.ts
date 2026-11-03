import { HOME } from "@/lib/agentmail";
import { passwordOk } from "@/lib/auth";
import { toGardens } from "@/lib/gardens";
import { getCachedProjects } from "@/lib/state";

// Never prerender: projects appear whenever an agent registers a new one.
export const dynamic = "force-dynamic";

// Every garden, behind HQ_PASSWORD: project names can be private. Always a POST, so the password stays in the body.
export async function POST(req: Request) {
  const { password } = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (!passwordOk(password)) return Response.json({ error: "Wrong password." }, { status: 401 });
  try {
    return Response.json({ gardens: toGardens(await getCachedProjects(), HOME) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
