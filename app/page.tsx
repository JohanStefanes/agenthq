import { getState } from "@/lib/state";
import HQ from "./HQ";

export const dynamic = "force-dynamic";

export default async function Page() {
  const initial = await getState().catch(() => null);
  return <HQ initial={initial} />;
}
