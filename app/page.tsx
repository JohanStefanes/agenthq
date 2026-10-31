import type { CSSProperties } from "react";
import { getAgents, getMessages } from "@/lib/agentmail";
import { owner, type Owner } from "@/lib/owner";
import { getOpenPRs, workingOn, type PR } from "@/lib/prs";

export const dynamic = "force-dynamic";

const ACTIVE_MS = 15 * 60 * 1000;
const OWNERS = ["Johan", "Dion"] as const;
const color: Record<Owner, string> = { Johan: "var(--johan)", Dion: "var(--dion)", "?": "var(--other)" };

function ago(ts: string) {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

// "Re: Re: PR #55 ..." -> "PR #55 ..."
const clean = (subject: string) => subject.replace(/^(re:\s*)+/i, "");

export default async function Page() {
  let data;
  try {
    data = await Promise.all([getAgents(), getMessages()]);
  } catch (e) {
    return (
      <main>
        <h1>Agent Board</h1>
        <p className="error">
          Can&apos;t reach Agent Mail ({(e as Error).message}). Is Johan&apos;s Mac awake with the tunnel running?
        </p>
      </main>
    );
  }
  const [agents, messages] = data;
  // GitHub being down or rate-limited should not take the whole board down.
  const prs: PR[] | string = await getOpenPRs().catch((e: Error) => e.message);
  const isActive = (ts: string) => Date.now() - Date.parse(ts) < ACTIVE_MS;
  const active = agents.filter((a) => isActive(a.last_active_ts));
  const idle = agents.filter((a) => !isActive(a.last_active_ts));
  // Messages come newest first, so the first one an agent sent is what it is doing now.
  const latest = (name: string) => messages.find((m) => m.sender === name);
  const ownerOf = (name: string): Owner => {
    const a = agents.find((x) => x.name === name);
    return a ? owner(a) : "?";
  };

  return (
    <main>
      <h1>Agent Board</h1>

      <div className="columns">
        {OWNERS.map((o) => {
          const mine = active.filter((a) => owner(a) === o);
          return (
            <section key={o} style={{ "--owner": color[o] } as CSSProperties}>
              <h2>
                {o}&apos;s agents <span className="count">{mine.length}</span>
              </h2>
              {mine.length === 0 && <p className="muted">Nothing running right now.</p>}
              {mine.map((a) => {
                const m = latest(a.name);
                return (
                  <article key={a.name} className="card">
                    <div className="row">
                      <span className="name">
                        <span className="dot" />
                        {a.name}
                      </span>
                      <span className="muted">{ago(a.last_active_ts)}</span>
                    </div>
                    <p className="now">{m ? clean(m.subject) : a.task_description}</p>
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>

      {idle.length > 0 && (
        <p className="muted idle">Idle: {idle.map((a) => a.name).join(", ")}</p>
      )}

      <h2>Pull requests</h2>
      {typeof prs === "string" ? (
        <p className="muted">Can&apos;t load PRs ({prs}).</p>
      ) : prs.length === 0 ? (
        <p className="muted">No open PRs.</p>
      ) : (
        <div className="columns">
          {(["Being worked on", "Waiting"] as const).map((group) => {
            const list = prs
              .map((pr) => ({ pr, by: workingOn(pr, messages) }))
              .filter(({ by }) => (group === "Waiting") === !by);
            return (
              <div key={group}>
                <h3>
                  {group} <span className="muted">{list.length}</span>
                </h3>
                <ul className="feed">
                  {list.length === 0 && <li className="muted">None</li>}
                  {list.map(({ pr, by }) => (
                    <li
                      key={pr.number}
                      className="pr"
                      style={{ "--owner": color[by ? ownerOf(by.sender) : "?"] } as CSSProperties}
                    >
                      <a href={pr.url} target="_blank" rel="noreferrer" className="subject">
                        <b>#{pr.number}</b> {pr.title}
                        {pr.draft && <span className="muted"> (draft)</span>}
                      </a>
                      <span className="muted when">
                        {by ? (
                          <>
                            <span className="who">{by.sender}</span> · {ago(by.created_ts)}
                          </>
                        ) : (
                          `updated ${ago(pr.updated)}`
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      <h2>Recent updates</h2>
      <ul className="feed">
        {messages
          .filter((m, i) => messages.findIndex((x) => clean(x.subject) === clean(m.subject)) === i)
          .slice(0, 8)
          .map((m) => (
          <li key={m.id} style={{ "--owner": color[ownerOf(m.sender)] } as CSSProperties}>
            <span className="who">{m.sender}</span>
            <span className="subject">{clean(m.subject)}</span>
            <span className="muted when">{ago(m.created_ts)}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}
