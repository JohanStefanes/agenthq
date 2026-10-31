import type { CSSProperties } from "react";
import { getAgents, getMessages, type Agent } from "@/lib/agentmail";
import { avatar } from "@/lib/avatar";
import { owner, type Owner } from "@/lib/owner";
import { getOpenPRs, workingOn, type PR } from "@/lib/prs";

export const dynamic = "force-dynamic";

const ACTIVE_MS = 15 * 60 * 1000;
const OWNERS = ["Johan", "Dion"] as const;
const color: Record<Owner, string> = { Johan: "var(--johan)", Dion: "var(--dion)", "?": "var(--other)" };
const tool: Record<string, string> = { "claude-code": "Claude", codex: "Codex" };

function ago(ts: string) {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

// "Re: Re: PR #55 ..." -> "PR #55 ..."
const clean = (subject: string) => subject.replace(/^(re:\s*)+/i, "");
const ownerVar = (o: Owner) => ({ "--owner": color[o] }) as CSSProperties;

export default async function Page() {
  let data;
  try {
    data = await Promise.all([getAgents(), getMessages()]);
  } catch (e) {
    return (
      <main>
        <h1>🏢 Agent HQ</h1>
        <p className="error">
          🔌 The office is dark: can&apos;t reach Agent Mail ({(e as Error).message}). Is Johan&apos;s Mac awake with
          the tunnel running?
        </p>
      </main>
    );
  }
  const [agents, messages] = data;
  // GitHub being down or rate-limited should not take the whole board down.
  const prs: PR[] | string = await getOpenPRs().catch((e: Error) => e.message);

  const isActive = (a: Agent) => Date.now() - Date.parse(a.last_active_ts) < ACTIVE_MS;
  const idle = agents.filter((a) => !isActive(a));
  // Messages come newest first, so the first one an agent sent is what it is doing now.
  const latest = (name: string) => messages.find((m) => m.sender === name);
  const ownerOf = (name: string): Owner => {
    const a = agents.find((x) => x.name === name);
    return a ? owner(a) : "?";
  };
  const prRows = typeof prs === "string" ? [] : prs.map((pr) => ({ pr, by: workingOn(pr, messages) }));
  const waiting = prRows.filter((r) => !r.by).map((r) => r.pr);
  const onDesk = (name: string) => prRows.filter((r) => r.by?.sender === name).map((r) => r.pr);

  return (
    <main>
      <header>
        <h1>🏢 Agent HQ</h1>
        <span className="muted">{agents.length - idle.length} at their desks · refreshes every 15s</span>
      </header>

      <div className="rooms">
        {OWNERS.map((o) => {
          const mine = agents.filter((a) => isActive(a) && owner(a) === o);
          return (
            <section key={o} className="room" style={ownerVar(o)}>
              <h2 className="door">
                🚪 {o}&apos;s office <span className="count">{mine.length}</span>
              </h2>
              {mine.length === 0 && <p className="empty">Lights off. Nobody&apos;s working here right now.</p>}
              <div className="stations">
                {mine.map((a, i) => {
                  const m = latest(a.name);
                  const papers = onDesk(a.name);
                  return (
                    <article key={a.name} className="station" aria-label={`${a.name} is working`}>
                      <p className="bubble">{m ? clean(m.subject) : a.task_description}</p>
                      <div className="scene">
                        <span className="avatar" style={{ animationDelay: `${i * 0.4}s` }}>
                          {avatar(a.name)}
                        </span>
                        <span className="monitor">
                          <span className="screen">
                            <i />
                            <i />
                            <i />
                          </span>
                          <span className="sticker">{tool[a.program] ?? a.program}</span>
                        </span>
                      </div>
                      <div className="desk">
                        {papers.map((pr) => (
                          <a key={pr.number} className="note" href={pr.url} target="_blank" rel="noreferrer" title={pr.title}>
                            #{pr.number}
                          </a>
                        ))}
                        <span className="mug">☕</span>
                      </div>
                      <div className="plate">
                        <b>{a.name}</b> <span className="muted">· {ago(a.last_active_ts)}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <div className="lower">
        <section className="panel inbox">
          <h2>📥 PR inbox: waiting for someone</h2>
          {typeof prs === "string" ? (
            <p className="muted">Can&apos;t load PRs ({prs}).</p>
          ) : waiting.length === 0 ? (
            <p className="muted">Inbox zero 🎉 every open PR is on someone&apos;s desk.</p>
          ) : (
            <div className="papers">
              {waiting.map((pr) => (
                <a key={pr.number} className="paper" href={pr.url} target="_blank" rel="noreferrer">
                  <b>#{pr.number}</b> {pr.title}
                  {pr.draft && <span className="muted"> (draft)</span>}
                  <span className="muted small">updated {ago(pr.updated)}</span>
                </a>
              ))}
            </div>
          )}
        </section>

        <section className="panel lounge">
          <h2>🛋️ Break room</h2>
          {idle.length === 0 ? (
            <p className="muted">Empty. Everyone&apos;s working!</p>
          ) : (
            <div className="sleepers">
              {idle.map((a) => (
                <span key={a.name} className="sleeper" style={ownerVar(owner(a))} title={`${a.name}: last seen ${ago(a.last_active_ts)}`}>
                  <span className="zzz">💤</span>
                  <span className="avatar small">{avatar(a.name)}</span>
                  <span className="tag">{a.name}</span>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="panel">
        <h2>💬 Office chatter</h2>
        <ul className="chatter">
          {messages
            .filter((m, i) => messages.findIndex((x) => clean(x.subject) === clean(m.subject)) === i)
            .slice(0, 6)
            .map((m) => (
              <li key={m.id} style={ownerVar(ownerOf(m.sender))}>
                <span className="avatar tiny">{avatar(m.sender)}</span>
                <span className="who">{m.sender}</span>
                <span className="subject">{clean(m.subject)}</span>
                <span className="muted small">{ago(m.created_ts)}</span>
              </li>
            ))}
        </ul>
      </section>
    </main>
  );
}
