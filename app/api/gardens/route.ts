import { revalidateTag } from "next/cache";
import { ensureProject, HOME } from "@/lib/agentmail";
import { passwordOk } from "@/lib/auth";
import { likelyParent, toGardens, toNewGarden } from "@/lib/gardens";
import { getCachedProjects, linkRepo } from "@/lib/state";

// Never prerender: projects appear whenever an agent registers a new one.
export const dynamic = "force-dynamic";

// Every garden, behind HQ_PASSWORD: project names can be private. With a path it adds one first.
// Always a POST, so the password stays in the body.
export async function POST(req: Request) {
  const { password, path, repo } = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (!passwordOk(password)) return Response.json({ error: "Wrong password." }, { status: 401 });
  try {
    if (path === undefined) {
      const projects = await getCachedProjects();
      return Response.json({ gardens: toGardens(projects, HOME), parent: likelyParent(projects) });
    }
    const add = toNewGarden(path, repo);
    if (typeof add === "string") return Response.json({ error: add }, { status: 400 });
    const project = await ensureProject(add.path);
    revalidateTag("hq-projects", { expire: 0 }); // or the new garden would 404 for up to a minute
    // The garden exists by now, so a missing PR link is worth a warning, not a failure.
    const warning = add.repo ? await linkRepo(project.slug, add.repo).then(() => undefined, () => "Garden added, but its PRs couldn't be linked.") : undefined;
    return Response.json({ slug: project.slug, home: project.slug === HOME.slug, warning });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
