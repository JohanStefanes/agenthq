import { getCachedState } from "@/lib/state";
import HQ from "./HQ";

export const dynamic = "force-dynamic";

export default async function Page() {
  const initial = await getCachedState().catch(() => null);
  return <HQ initial={initial} />;
}
