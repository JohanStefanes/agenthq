import { HOME } from "@/lib/agentmail";
import { getCachedState } from "@/lib/state";
import HQ from "./HQ";

// Rendered per request with live data, so the first paint already shows the agents.
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ garden?: string | string[] }> }) {
  const { garden } = await searchParams;
  // Other gardens need the password, which only the browser has: they fill in on the first poll.
  if (garden && typeof garden === "string" && garden !== HOME.slug) return <HQ initial={null} garden={garden} />;
  const initial = await getCachedState(HOME).catch(() => null);
  return <HQ initial={initial} garden={null} />;
}
