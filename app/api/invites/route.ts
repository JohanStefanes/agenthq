import { HOME } from "@/lib/agentmail";
import { forgetGuest, refuse } from "@/lib/auth";
import { toGardens } from "@/lib/gardens";
import { createInvite, listInvites, revokeInvite, toInvite } from "@/lib/invites";
import { cleanName } from "@/lib/presence";
import { getCachedProjects } from "@/lib/state";

// Never prerender or cache: invites change whenever the owner makes or revokes one.
export const dynamic = "force-dynamic";

// The owner's invites, behind HQ_PASSWORD. Without a name it lists them, with one it creates that person's invite and returns the token for the link.
// Always a POST, so the password stays in the body.
export async function POST(req: Request) {
  const { password, ...input } = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const refused = await refuse(req, password);
  if (refused) return refused;
  try {
    if (input.name === undefined) return Response.json({ invites: await listInvites() });
    const known = toGardens(await getCachedProjects(), HOME).map((g) => g.slug);
    const invite = toInvite(input, known);
    if (typeof invite === "string") return Response.json({ error: invite }, { status: 400 });
    const token = await createInvite(invite, Date.now());
    forgetGuest(invite.name);
    return Response.json({ name: invite.name, token });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

// Revokes one invite for good: the next poll of that guest is refused.
export async function DELETE(req: Request) {
  const { password, name } = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const refused = await refuse(req, password);
  if (refused) return refused;
  const clean = typeof name === "string" ? cleanName(name) : "";
  if (!clean) return Response.json({ error: "Say whose invite to revoke." }, { status: 400 });
  try {
    await revokeInvite(clean);
    forgetGuest(clean);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
