import { getCachedState } from "@/lib/state";
import HQ from "./HQ";

// Rendered per request with live data, so the first paint already shows the agents.
export const dynamic = "force-dynamic";

export default async function Page() {
  const initial = await getCachedState().catch(() => null);
  return <HQ initial={initial} />;
}
