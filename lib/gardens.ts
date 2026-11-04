import { asking } from "./attention.ts";

// A garden is one Agent Mail project on its own map. Invited guests only see the gardens on their invite.
export type Project = { slug: string; human_key: string; created_at?: string };
export type Garden = { slug: string; name: string; home: boolean; hidden: boolean };
// How the owner arranged the gardens: Agent Mail only knows a folder path.
export type GardenPrefs = { names: Record<string, string>; hidden: string[]; order: string[] };
export const NO_PREFS: GardenPrefs = { names: {}, hidden: [], order: [] };
// What the switcher shows per garden. Counts only, so it says nothing a guest's view hides.
export type Pulse = { active: number; asks: number; last: string | null };

// Agents seen within this window count as working; after that they rest at the campfire.
export const ACTIVE_MS = 15 * 60 * 1000;
const MAX_NAME = 40;

// "/Users/me/dev/my-repo/" -> "my-repo"
export const gardenName = (humanKey: string) => humanKey.split("/").filter(Boolean).pop() ?? humanKey;

// Home first, the rest in the owner's order, new ones after that by name.
export function toGardens(projects: Project[], home: Project, prefs = NO_PREFS): Garden[] {
  const nameOf = (p: Project) => (Object.hasOwn(prefs.names, p.slug) ? prefs.names[p.slug] : gardenName(p.human_key));
  const rank = (p: Project) => {
    const i = prefs.order.indexOf(p.slug);
    return i < 0 ? prefs.order.length : i;
  };
  return [home, ...projects.filter((p) => p.slug !== home.slug).sort((a, b) => rank(a) - rank(b) || nameOf(a).localeCompare(nameOf(b)))].map((p) => ({
    slug: p.slug,
    name: nameOf(p),
    home: p.slug === home.slug,
    hidden: p.slug !== home.slug && prefs.hidden.includes(p.slug),
  }));
}

// The prefs after one change from untrusted input, or the reason it is refused. An empty name goes back to the folder's name.
export function changedPrefs(prefs: GardenPrefs, change: { slug?: unknown; name?: unknown; hidden?: unknown; order?: unknown }, known: string[], home: string): GardenPrefs | string {
  if (change.order !== undefined) {
    const { order } = change;
    if (!Array.isArray(order) || order.some((slug) => !known.includes(slug)) || new Set(order).size !== order.length) return "That is not an order of your gardens.";
    return { ...prefs, order };
  }
  const slug = change.slug;
  if (typeof slug !== "string" || !known.includes(slug)) return "No such garden.";
  if (change.name !== undefined) {
    if (typeof change.name !== "string") return "Give a name.";
    const name = change.name.trim();
    // eslint-disable-next-line no-control-regex
    if (name.length > MAX_NAME || /[\u0000-\u001f\u007f]/.test(name)) return `Use at most ${MAX_NAME} plain characters.`;
    const { [slug]: _old, ...names } = prefs.names;
    return { ...prefs, names: name ? { ...names, [slug]: name } : names };
  }
  if (typeof change.hidden !== "boolean") return "Nothing to change.";
  if (slug === home) return "The home garden can't be hidden.";
  const others = prefs.hidden.filter((s) => s !== slug);
  return { ...prefs, hidden: change.hidden ? [...others, slug] : others };
}

// The order after moving one visible garden a place up or down. Home stays first, hidden ones keep to the end.
export function movedOrder(gardens: Garden[], slug: string, by: -1 | 1): string[] {
  const shown = gardens.filter((g) => !g.home && !g.hidden).map((g) => g.slug);
  const i = shown.indexOf(slug);
  const j = i + by;
  if (i >= 0 && j >= 0 && j < shown.length) [shown[i], shown[j]] = [shown[j], shown[i]];
  return [...shown, ...gardens.filter((g) => g.hidden).map((g) => g.slug)];
}

// One garden's status, from its agents and its newest messages.
export function pulseOf(agents: { name: string; last_active_ts: string }[], messages: Parameters<typeof asking>[1], now = Date.now()): Pulse {
  const seen = agents.map((a) => a.last_active_ts).sort();
  return {
    active: agents.filter((a) => now - Date.parse(a.last_active_ts) < ACTIVE_MS).length,
    asks: agents.filter((a) => asking(a.name, messages, now)).length,
    last: seen[seen.length - 1] ?? null,
  };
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
