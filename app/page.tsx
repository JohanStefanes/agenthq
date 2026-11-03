import { HOME } from "@/lib/agentmail";
import HQ from "./HQ";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ garden?: string | string[] }> }) {
  const { garden } = await searchParams;
  // Reading needs the password or an invite, which only the browser has: the page holds no data, the first poll fills it in.
  return <HQ initial={null} garden={garden && typeof garden === "string" && garden !== HOME.slug ? garden : null} />;
}
