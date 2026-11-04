import { forgetGuest, readerOf, throttled } from "@/lib/auth";
import { createAgentKey } from "@/lib/invites";
import { taggable } from "@/lib/owner";

// Never prerender or cache: every call makes a new key.
export const dynamic = "force-dynamic";

const MAX_KEYS = 5;

// A new agent key for a guest invited to join, replacing their old one. It is only ever returned here.
export async function POST(req: Request) {
  const reader = await readerOf(req);
  if (reader instanceof Response) return reader;
  if (reader === "full") return Response.json({ error: "The owner's agents connect directly." }, { status: 400 });
  if (reader.role !== "join") return Response.json({ error: "Your invite can only watch." }, { status: 403 });
  // Invites from before names had to fit an owner tag: their agents couldn't show as theirs.
  if (!taggable(reader.name)) return Response.json({ error: "Ask the owner for a new invite under a one-word name." }, { status: 400 });
  const tooFast = await throttled(reader, "key", undefined, MAX_KEYS);
  if (tooFast) return tooFast;
  try {
    const key = await createAgentKey(reader.name);
    forgetGuest(reader.name);
    return key ? Response.json({ key }) : Response.json({ error: "Your invite is gone." }, { status: 401 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
