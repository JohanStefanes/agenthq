// A garden is one Agent Mail project on its own map. The board is public, so only the home garden is open to everyone.
export type Project = { slug: string; human_key: string };
export type Garden = { slug: string; name: string; home: boolean };

// "/Users/me/dev/my-repo/" -> "my-repo"
export const gardenName = (humanKey: string) => humanKey.split("/").filter(Boolean).pop() ?? humanKey;

// Home first, the rest by name.
export function toGardens(projects: Project[], home: Project): Garden[] {
  return [home, ...projects.filter((p) => p.slug !== home.slug).sort((a, b) => gardenName(a.human_key).localeCompare(gardenName(b.human_key)))].map(
    (p) => ({ slug: p.slug, name: gardenName(p.human_key), home: p.slug === home.slug }),
  );
}

// Which project a request may read, or the status to refuse with. The project list stays unread without the password.
export async function openGarden(slug: string | null, home: Project, authed: boolean, list: () => Promise<Project[]>): Promise<Project | 401 | 404> {
  if (!slug || slug === home.slug) return home;
  if (!authed) return 401;
  return (await list()).find((p) => p.slug === slug) ?? 404;
}
