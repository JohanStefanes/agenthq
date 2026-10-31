import { unstable_cache } from "next/cache";
import { activity, type Activity } from "./activity";
import { getAgents, getMessages } from "./agentmail";
import { avatar } from "./avatar";
import { owner, type Owner } from "./owner";
import { getOpenPRs, workingOn } from "./prs";

const ACTIVE_MS = 15 * 60 * 1000;
// Agent Mail never forgets an agent, so one idle this long has almost certainly ended its session.
const RETIRED_MS = 2 * 60 * 60 * 1000;
const TOOL: Record<string, string> = { "claude-code": "Claude", codex: "Codex" };

// "Re: Re: PR #55 ..." -> "PR #55 ..."
const clean = (subject: string) => subject.replace(/^(re:\s*)+/i, "");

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
  level: number;
  quests: number[];
};
export type Quest = { number: number; title: string; url: string; draft: boolean; updated: string; hero?: string };
export type Chat = { id: number; sender: string; owner: Owner; avatar: string; text: string; body: string; to: string[]; ts: string };
export type HQState = { at: string; heroes: Hero[]; quests: Quest[] | null; questError?: string; chat: Chat[] };

// One fetch from Agent Mail per 15 s, shared by every viewer and tab, instead of one per poll per tab.
export const getCachedState = unstable_cache(() => getState(), ["hq-state"], { revalidate: 15 });

export async function getState(): Promise<HQState> {
  const [agents, messages] = await Promise.all([getAgents(), getMessages()]);
  // GitHub being down or rate-limited should not take the whole board down.
  const prs = await getOpenPRs().catch((e: Error) => e);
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
        level: 1 + sent.length,
        quests: (quests ?? []).filter((q) => q.hero === a.name).map((q) => q.number),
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
  };
}
