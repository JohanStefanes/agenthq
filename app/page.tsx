import type { CSSProperties } from "react";
import { getAgents, getMessages, getReservations } from "@/lib/agentmail";
import { owner, type Owner } from "@/lib/owner";

export const dynamic = "force-dynamic";

const ACTIVE_MS = 10 * 60 * 1000;
const color: Record<Owner, string> = { Johan: "var(--johan)", Dion: "var(--dion)", "?": "var(--other)" };

function ago(ts: string) {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

export default async function Page() {
  let data;
  try {
    data = await Promise.all([getAgents(), getReservations(), getMessages()]);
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
  const [agents, reservations, messages] = data;
  const ownerOf = new Map(agents.map((a) => [a.name, owner(a)]));
  const ownerStyle = (name: string) => ({ "--owner": color[ownerOf.get(name) ?? "?"] }) as CSSProperties;
  const active = (ts: string) => Date.now() - Date.parse(ts) < ACTIVE_MS;

  return (
    <main>
      <header>
        <h1>Agent Board</h1>
        <div className="legend">
          {(["Johan", "Dion"] as const).map((o) => (
            <span key={o} className="badge" style={{ "--owner": color[o] } as CSSProperties}>
              {o} · {agents.filter((a) => ownerOf.get(a.name) === o && active(a.last_active_ts)).length} active
            </span>
          ))}
        </div>
      </header>

      <h2>Agents</h2>
      <div className="grid">
        {agents.map((a) => {
          const on = active(a.last_active_ts);
          const files = reservations.filter((r) => r.agent === a.name);
          return (
            <section key={a.name} className={`card${on ? "" : " idle"}`} style={ownerStyle(a.name)}>
              <div className="row">
                <span className="name">
                  <span className={`dot${on ? " on" : ""}`} />
                  {a.name}
                </span>
                <span className="badge">{ownerOf.get(a.name)}</span>
              </div>
              <p className="task">{a.task_description}</p>
              <div className="muted">
                {a.program} · {a.model} · {ago(a.last_active_ts)}
              </div>
              {files.length > 0 && (
                <ul className="files">
                  {files.map((f) => (
                    <li key={f.path_pattern} title={f.reason}>
                      🔒 {f.path_pattern}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <h2>Latest messages</h2>
      <div className="feed">
        {messages.map((m) => (
          <div key={m.id} className="msg" style={ownerStyle(m.sender)}>
            <div className="row">
              <span>
                <span className="who">{m.sender}</span>
                <span className="muted"> → {m.recipient_names.join(", ")}</span>
              </span>
              <span className="muted">{ago(m.created_ts)}</span>
            </div>
            <div>{m.subject}</div>
            <div className="excerpt">{m.excerpt}</div>
          </div>
        ))}
      </div>
    </main>
  );
}
