import { unstable_cache } from "next/cache";
import { activity, type Activity } from "./activity";
import { asking } from "./attention";
import { getAgents, getHistory, getMessages, getProjects, getReservations, HOME, type Message } from "./agentmail";
import { refuse } from "./auth";
import { openGarden, type Project } from "./gardens";
import { avatar } from "./avatar";
import { owner, type Owner } from "./owner";
import { getOpenPRs, repoOf, workingOn, type PR } from "./prs";
import { redact } from "./redact";
import { redis } from "./talk";

// Agents seen within this window count as working; after that they rest at the campfire.
const ACTIVE_MS = 15 * 60 * 1000;
// Agent Mail never forgets an agent, so one idle this long has almost certainly ended its session.
const RETIRED_MS = 2 * 60 * 60 * 1000;
const TOOL: Record<string, string> = { "claude-code": "Claude", codex: "Codex" };

// "Re: Re: PR #55 ..." -> "PR #55 ..."
const clean = (subject: string) => subject.replace(/^(re:\s*)+/i, "");

// An agent as the map shows it.
export type Hero = {
  name: string;
  owner: Owner;
  avatar: string;
  tool: string;
  model: string;
  active: boolean;
  activity: Activity | "resting" | "retired";
  lastActive: string;
  since: string;
  doing: string;
  task: string; // what it registered to work on
  level: number;
  quests: number[];
  asks: string | null; // what it is asking a human for, if anything
  files: string[]; // file reservations it holds
  stale: boolean; // idle but still holds files: probably a dead session blocking others
};
// An open PR plus the agent working on it, if any.
export type Quest = PR & { hero?: string };
// One Agent Mail message as the dock's chat shows it.
export type Chat = { id: number; sender: string; owner: Owner; avatar: string; text: string; body: string; to: string[]; ts: string };
// A file reservation, trimmed for the FILES tab.
export type Lock = { agent: string; path: string; reason: string; expires: string };
// Everything the client needs for one frame of the board.
export type HQState = { at: string; heroes: Hero[]; quests: Quest[] | null; questError?: string; chat: Chat[]; locks: Lock[] };
// One message from the day's history, for the replay.
export type Past = { sender: string; subject: string; excerpt: string; ts: string };

// Every text from Agent Mail passes this before it can reach the board.
const scrub = (m: Message): Message => ({ ...m, subject: redact(m.subject), excerpt: redact(m.excerpt ?? ""), body_md: m.body_md && redact(m.body_md) });

// One fetch from Agent Mail per 15 s, shared by every viewer and tab, instead of one per poll per tab.
// The garden is an argument, so each one gets its own cache entry. Check access with gardenOf first.
export const getCachedState = unstable_cache((garden: Project) => getState(garden), ["hq-state"], { revalidate: 15 });
export const getCachedProjects = unstable_cache(() => getProjects(), ["hq-projects"], { revalidate: 60, tags: ["hq-projects"] });

// A garden's GitHub repo, set when it was added in the board. In Redis, so linking one needs no redeploy.
const REPOS_KEY = "garden-repos";
export async function linkRepo(slug: string, repo: string) {
  await redis([["HSET", REPOS_KEY, slug, repo]]);
}
const linkedRepo = async (slug: string) => ((await redis([["HGET", REPOS_KEY, slug]]))[0] as string | null) ?? null;

// The garden a request asks for (?garden=slug, password in the x-hq-password header), or the response refusing it.
export async function gardenOf(req: Request): Promise<Project | Response> {
  const slug = new URL(req.url).searchParams.get("garden");
  // The home garden is open, so a viewer's password only matters for viewOf.
  const refused = !slug || slug === HOME.slug ? null : await refuse(req, req.headers.get("x-hq-password"));
  if (refused && refused.status !== 401) return refused;
  const garden = await openGarden(slug, HOME, !refused, getCachedProjects);
  if (garden === 401) return Response.json({ error: "This garden needs the HQ password." }, { status: 401 });
  if (garden === 404) return Response.json({ error: "No such garden." }, { status: 404 });
  return garden;
}

// How much of a garden this request may read, or the response refusing a wrong password. Check access with gardenOf first.
export async function viewOf(req: Request, garden: Project): Promise<"full" | "public" | Response> {
  if (garden.slug !== HOME.slug) return "full";
  const password = req.headers.get("x-hq-password");
  if (!password) return "public";
  const refused = await refuse(req, password);
  if (refused?.status === 401) return refused; // so a browser with an old password forgets it instead of locking its address out
  return refused ? "public" : "full";
}

// Builds the whole board from Agent Mail and GitHub. Use getCachedState from pages and routes.
export async function getState(garden: Project): Promise<HQState> {
  const [agents, messages, reservations] = await Promise.all([
    getAgents(garden).then((all) => all.map((a) => ({ ...a, task_description: redact(a.task_description ?? "") }))),
    getMessages(garden).then((all) => all.map(scrub)),
    // Reservations are extra: if they fail, the board still works.
    getReservations(garden).catch(() => []),
  ]);
  const locks: Lock[] = reservations.map((r) => ({ agent: r.agent, path: r.path_pattern, reason: redact(r.reason ?? ""), expires: r.expires_ts }));
  // GitHub being down or rate-limited should not take the whole board down.
  const repo = repoOf(garden.slug, garden.slug === HOME.slug) ?? (await linkedRepo(garden.slug).catch(() => null));
  const prs = repo ? await getOpenPRs(repo).catch((e: Error) => e) : new Error("no GitHub repo linked to this garden");
  const now = Date.now();
  const quests =
    prs instanceof Error ? null : prs.map((pr) => ({ ...pr, hero: workingOn(pr, messages, now)?.sender }));
  const ownerOf = (name: string): Owner => {
    const a = agents.find((x) => x.name === name);
    return a ? owner(a) : "?";
  };

  return {
    at: new Date(now).toISOString(),
    heroes: agents.map((a) => {
      // Messages come newest first, so the first one an agent sent is what it is doing now.
      const sent = messages.filter((m) => m.sender === a.name);
      const active = now - Date.parse(a.last_active_ts) < ACTIVE_MS;
      const files = locks.filter((l) => l.agent === a.name).map((l) => l.path);
      return {
        name: a.name,
        owner: owner(a),
        avatar: avatar(a.name),
        tool: TOOL[a.program] ?? a.program,
        model: a.model,
        active,
        activity: active
          ? activity(sent[0]?.subject ?? "", sent[0]?.excerpt ?? "", a.task_description)
          : now - Date.parse(a.last_active_ts) < RETIRED_MS
            ? "resting"
            : "retired",
        lastActive: a.last_active_ts,
        since: a.inception_ts,
        doing: sent[0] ? clean(sent[0].subject) : a.task_description,
        task: a.task_description,
        level: 1 + sent.length,
        quests: (quests ?? []).filter((q) => q.hero === a.name).map((q) => q.number),
        asks: asking(a.name, messages, now),
        files,
        stale: !active && files.length > 0,
      };
    }),
    quests,
    questError: prs instanceof Error ? prs.message : undefined,
    // Every recent message, newest first, with its full body so the chat can be read in the dock.
    chat: messages.map((m) => ({
        id: m.id,
        sender: m.sender,
        owner: ownerOf(m.sender),
        avatar: avatar(m.sender),
        text: clean(m.subject),
        body: (m.body_md ?? m.excerpt ?? "").slice(0, 4000),
        to: m.recipient_names ?? [],
        ts: m.created_ts,
      })),
    locks,
  };
}

// The day's messages, trimmed to what the replay needs. Fetched only when someone opens the replay.
export const getCachedHistory = unstable_cache(
  async (garden: Project): Promise<Past[]> =>
    (await getHistory(garden)).map(scrub).map((m) => ({ sender: m.sender, subject: clean(m.subject), excerpt: m.excerpt.slice(0, 200), ts: m.created_ts })),
  ["hq-history"],
  { revalidate: 300 },
);
