// A garden is one Agent Mail project on its own map. Invited guests only see the home garden; the others need the password.
export type Project = { slug: string; human_key: string; created_at?: string };
export type Garden = { slug: string; name: string; home: boolean };

// "/Users/me/dev/my-repo/" -> "my-repo"
export const gardenName = (humanKey: string) => humanKey.split("/").filter(Boolean).pop() ?? humanKey;

// Home first, the rest by name.
export function toGardens(projects: Project[], home: Project): Garden[] {
  return [home, ...projects.filter((p) => p.slug !== home.slug).sort((a, b) => gardenName(a.human_key).localeCompare(gardenName(b.human_key)))].map(
    (p) => ({ slug: p.slug, name: gardenName(p.human_key), home: p.slug === home.slug }),
  );
}

const REPO = /^[A-Za-z0-9_-][A-Za-z0-9._-]*\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

// A project to add, from untrusted input, or the reason it is not one. The path is how sessions find their garden, so it has to be the repo root.
export function toNewGarden(path: unknown, repo: unknown): { path: string; repo: string | null } | string {
  if (typeof path !== "string") return "Give the folder's full path, starting with /.";
  const clean = path.trim().replace(/\/+$/, "");
  if (!clean.startsWith("/") || clean.length > 500) return "Give the folder's full path, starting with /.";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(clean) || clean.slice(1).split("/").some((part) => part === "" || part === "." || part === "..")) return "That is not a valid path.";
  if (repo === undefined || repo === null || repo === "") return { path: clean, repo: null };
  if (typeof repo !== "string" || !REPO.test(repo)) return "The GitHub repo must look like owner/name.";
  return { path: clean, repo };
}

// The GitHub repo in a .git/config, if origin points to GitHub.
export function repoFromGitConfig(config: string): string | null {
  const origin = config.match(/\[remote "origin"\]([^[]*)/)?.[1] ?? "";
  const url = origin.match(/^\s*url\s*=\s*(\S+)\s*$/m)?.[1] ?? "";
  const repo = url.match(/^(?:(?:https|ssh):\/\/(?:[^/@]+@)?|git@)github\.com[:/](.+?)(?:\.git)?\/?$/)?.[1] ?? "";
  return REPO.test(repo) ? repo : null;
}

// Where new projects probably live: next to the newest one.
export function likelyParent(projects: Project[]): string {
  const newest = projects.filter((p) => p.created_at).sort((a, b) => (a.created_at! < b.created_at! ? 1 : -1))[0] ?? projects[0];
  return newest ? newest.human_key.replace(/\/[^/]*\/?$/, "") : "";
}

// Which project a request may read, or the status to refuse with. The project list stays unread without the password.
export async function openGarden(slug: string | null, home: Project, authed: boolean, list: () => Promise<Project[]>): Promise<Project | 401 | 404> {
  if (!slug || slug === home.slug) return home;
  if (!authed) return 401;
  return (await list()).find((p) => p.slug === slug) ?? 404;
}
