"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Owner } from "@/lib/owner";
import type { HQState, Hero } from "@/lib/state";

const POLL_MS = 15_000;
const color: Record<Owner, string> = { Johan: "var(--johan)", Dion: "var(--dion)", "?": "var(--other)" };
const WINGS = [
  { owner: "Johan", left: 1 },
  { owner: "Dion", left: 51 },
] as const;
const DESKS_PER_WING = 6;

// Stage positions are % of a 16:10 map; everything is centred on its point.
const deskAt = (wingLeft: number, i: number) => ({ left: wingLeft + 8 + (i % 3) * 16, top: 30 + Math.floor(i / 3) * 24 });
// shortcut: 6 lounge spots; a 7th resting agent overlaps the first, spread wider if that happens.
const loungeAt = (i: number) => ({ left: 13 + (i % 3) * 12.5, top: 79 + (Math.floor(i / 3) % 2) * 11 });
const at = (p: { left: number; top: number }, extra?: CSSProperties) =>
  ({ left: `${p.left}%`, top: `${p.top}%`, ...extra }) as CSSProperties;
const tint = (o: Owner) => ({ "--owner": color[o] }) as CSSProperties;

function ago(ts: string, now: number) {
  const s = Math.max(0, Math.round((now - Date.parse(ts)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

type Toast = { id: number; text: string; owner: Owner };

export default function HQ({ initial }: { initial: HQState | null }) {
  const [state, setState] = useState(initial);
  const [online, setOnline] = useState(initial !== null);
  const [clock, setClock] = useState<number | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const prev = useRef(initial);

  useEffect(() => {
    let nextId = 0;
    const push = (text: string, owner: Owner = "?") => {
      const id = nextId++;
      setToasts((t) => [...t.slice(-2), { id, text, owner }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 7000);
    };
    // Turn the difference between two polls into game events.
    const announce = (a: HQState | null, b: HQState) => {
      if (!a) return;
      const awake = new Set(a.heroes.filter((h) => h.active).map((h) => h.name));
      b.heroes.filter((h) => h.active && !awake.has(h.name)).forEach((h) => push(`⚡ ${h.name} clocked in`, h.owner));
      if (a.quests && b.quests) {
        const open = new Set(b.quests.map((q) => q.number));
        a.quests.filter((q) => !open.has(q.number)).forEach((q) => push(`🏆 Quest complete! #${q.number} ${q.title}`));
        const known = new Set(a.quests.map((q) => q.number));
        b.quests.filter((q) => !known.has(q.number)).forEach((q) => push(`📜 New quest: #${q.number} ${q.title}`));
      }
      const seen = new Set(a.chat.map((c) => c.id));
      b.chat.filter((c) => !seen.has(c.id)).slice(0, 2).forEach((c) => push(`💬 ${c.sender}: ${c.text}`, c.owner));
    };

    setClock(Date.now());
    const tick = setInterval(() => setClock(Date.now()), 1000);
    const poll = setInterval(async () => {
      try {
        const res = await fetch("/api/state", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const next: HQState = await res.json();
        announce(prev.current, next);
        prev.current = next;
        setState(next);
        setOnline(true);
      } catch {
        setOnline(false);
      }
    }, POLL_MS);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, []);

  if (!state) {
    return (
      <main className="game">
        <div className="offline-screen">
          <h1>AGENT HQ</h1>
          <p>📡 Lost connection to HQ. Is Johan&apos;s Mac awake with the tunnel running?</p>
          <p className="blink">Retrying…</p>
        </div>
      </main>
    );
  }

  // Before the clock starts on the client, use the server's time so both renders match.
  const now = clock ?? Date.parse(state.at);
  const heroes = state.heroes;
  const active = heroes.filter((h) => h.active);

  // Each owner's agents get a fixed desk in order of arrival, so nobody swaps desks between polls.
  // shortcut: 6 desks per wing; a 7th agent of one owner waits in the break room, add a desk row if that happens.
  const deskOf = new Map<string, { left: number; top: number }>();
  const seated = new Map<string, Hero>(); // "Johan-0" -> hero
  for (const w of WINGS) {
    heroes
      .filter((h) => h.owner === w.owner)
      .sort((a, b) => a.since.localeCompare(b.since))
      .slice(0, DESKS_PER_WING)
      .forEach((h, i) => {
        deskOf.set(h.name, deskAt(w.left, i));
        seated.set(`${w.owner}-${i}`, h);
      });
  }
  const lounging = heroes.filter((h) => !h.active || !deskOf.has(h.name));
  const spot = (h: Hero) => {
    const desk = deskOf.get(h.name);
    if (h.active && desk) return { left: desk.left, top: desk.top - 12 };
    return loungeAt(lounging.indexOf(h));
  };
  const waiting = state.quests?.filter((q) => !q.hero) ?? [];

  return (
    <main className="game">
      <header className="hud">
        <span className="logo">AGENT HQ</span>
        <span className="stats">
          {WINGS.map((w) => (
            <span key={w.owner} style={tint(w.owner)} className="stat">
              ⚡ {w.owner.toUpperCase()} {active.filter((h) => h.owner === w.owner).length}
            </span>
          ))}
          <span className="stat">📜 QUESTS {state.quests?.length ?? "?"}</span>
        </span>
        <span className={online ? "live" : "live off"}>
          {online ? "● LIVE" : "⚠ OFFLINE"} {clock !== null && new Date(clock).toLocaleTimeString([], { hour12: false })}
        </span>
      </header>

      <div className="stage" aria-label="Office map">
        {WINGS.map((w) => (
          <div key={w.owner} className="wing" style={{ ...tint(w.owner), left: `${w.left}%` }}>
            <span className="sign">{w.owner.toUpperCase()}&apos;S WING</span>
          </div>
        ))}
        <div className="lounge">
          <span className="sign">BREAK ROOM</span>
          <span className="prop" style={at({ left: 9, top: 72 })}>🛋️</span>
          <span className="prop" style={at({ left: 9, top: 30 })}>☕</span>
          <span className="prop" style={at({ left: 94, top: 75 })}>🪴</span>
          <span className="prop" style={at({ left: 91, top: 50 })}>🕹️</span>
        </div>
        <div className="board">
          <span className="sign">QUEST BOARD</span>
          <div className="pins">
            {state.quests === null && <p className="board-empty">Board unreadable: {state.questError}</p>}
            {state.quests && waiting.length === 0 && <p className="board-empty">All quests taken 🎉</p>}
            {waiting.map((q, i) => (
              <a key={q.number} className="pin" href={q.url} target="_blank" rel="noreferrer" style={{ rotate: `${(i % 3) - 1}deg` }}>
                <b>#{q.number}</b> {q.title}
                <small>needs a hero · {ago(q.updated, now)}</small>
              </a>
            ))}
          </div>
        </div>

        {WINGS.flatMap((w) =>
          Array.from({ length: DESKS_PER_WING }, (_, i) => {
            const p = deskAt(w.left, i);
            const owner = seated.get(`${w.owner}-${i}`);
            const on = owner?.active;
            return (
              <div key={`${w.owner}-${i}`} className={on ? "desk on" : "desk"} style={{ ...at(p), ...tint(w.owner) }}>
                <span className="monitor">{on && <span className="code" />}</span>
                {owner?.quests.map((n) => (
                  <span key={n} className="scroll">📜#{n}</span>
                ))}
                {owner && !on && <span className="plate">{owner.name}</span>}
              </div>
            );
          }),
        )}

        {heroes.map((h, i) => (
          <button
            key={h.name}
            type="button"
            className={h.active ? "hero working" : "hero resting"}
            style={{ ...at(spot(h)), ...tint(h.owner) }}
          >
            <span className="tag">
              <i>Lv{h.level}</i> {h.name}
            </span>
            <span className="sprite" style={{ animationDelay: `${-i * 0.7}s`, animationDuration: `${5 + (i % 4)}s` }}>
              {h.avatar}
            </span>
            {h.active ? (
              <span className="bits" aria-hidden>
                <i>1</i>
                <i>0</i>
                <i>{"{"}</i>
              </span>
            ) : (
              <span className="zz" aria-hidden>z</span>
            )}
            {h.active && <span className="speech">{h.doing}</span>}
            <span className="card" role="tooltip">
              <b>{h.name}</b>
              <span>
                {h.owner}&apos;s agent · {h.tool} · {h.model}
              </span>
              <span>{h.active ? "🟢 working" : "💤 resting"} · seen {ago(h.lastActive, now)}</span>
              <span>📜 {h.quests.length ? h.quests.map((n) => `#${n}`).join(" ") : "no quest"}</span>
              <span className="doing">{h.doing}</span>
              <small>Lv = 1 + messages sent recently</small>
            </span>
          </button>
        ))}
      </div>

      <div className="panels">
        <section className="panel">
          <h2>CHAT LOG</h2>
          <ul className="chat">
            {state.chat.map((c) => (
              <li key={c.id} style={tint(c.owner)}>
                <span className="time">{new Date(c.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}</span>
                <span className="who">
                  {c.avatar} {c.sender}:
                </span>{" "}
                {c.text}
              </li>
            ))}
          </ul>
        </section>
        <section className="panel">
          <h2>QUEST LOG</h2>
          <ul className="quests">
            {state.quests === null && <li>Can&apos;t read GitHub ({state.questError}).</li>}
            {state.quests?.length === 0 && <li>No open quests. Victory! 🏆</li>}
            {state.quests?.map((q) => {
              const hero = heroes.find((h) => h.name === q.hero);
              return (
                <li key={q.number} style={tint(hero?.owner ?? "?")}>
                  <a href={q.url} target="_blank" rel="noreferrer">
                    {q.hero ? "⚔️" : "📜"} #{q.number} {q.title}
                  </a>
                  <span className="who">{q.hero ? `${hero?.avatar ?? ""} ${q.hero}` : "waiting for a hero"}</span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast" style={tint(t.owner)}>
            {t.text}
          </div>
        ))}
      </div>
    </main>
  );
}
