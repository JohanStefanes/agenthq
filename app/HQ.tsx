"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import type { Owner } from "@/lib/owner";
import { setMuted, sfx, type Sound } from "@/lib/sfx";
import type { HQState, Hero } from "@/lib/state";

const POLL_MS = 15_000;
const color: Record<Owner, string> = { Johan: "var(--johan)", Dion: "var(--dion)", "?": "var(--other)" };
const WINGS = [
  { owner: "Johan", left: 1 },
  { owner: "Dion", left: 51 },
] as const;
const DESKS_PER_WING = 6;
const SPEED = 24; // % of the map width per second
const ASPECT = 10 / 16; // map height / width, to measure distances in one unit
const REACH = 6;

type Point = { left: number; top: number };
type Me = "Johan" | "Dion" | "watch";

// Stage positions are % of a 16:10 map; everything is centred on its point.
const deskAt = (wingLeft: number, i: number) => ({ left: wingLeft + 8 + (i % 3) * 16, top: 30 + Math.floor(i / 3) * 24 });
// shortcut: 6 lounge spots; a 7th resting agent overlaps the first, spread wider if that happens.
const loungeAt = (i: number) => ({ left: 13 + (i % 3) * 12.5, top: 79 + (Math.floor(i / 3) % 2) * 11 });
// Props sit in the break room; their map position is break-room-relative.
const inLounge = (left: number, top: number) => ({ left: 1 + 0.48 * left, top: 64 + 0.345 * top });
const PROPS = {
  coffee: { at: inLounge(9, 30), icon: "☕", label: "Grab a coffee" },
  couch: { at: inLounge(9, 72), icon: "🛋️", label: "Take a nap" },
  arcade: { at: inLounge(91, 50), icon: "🕹️", label: "Play the leaderboard arcade" },
  plant: { at: inLounge(94, 75), icon: "🪴", label: "Water the plant" },
} as const;
const BOARD = { left: 75, top: 80 };
const SPAWN: Record<"Johan" | "Dion", Point> = { Johan: { left: 25, top: 62.5 }, Dion: { left: 75, top: 62.5 } };

const at = (p: Point, extra?: CSSProperties) => ({ left: `${p.left}%`, top: `${p.top}%`, ...extra }) as CSSProperties;
const tint = (o: Owner) => ({ "--owner": color[o] }) as CSSProperties;
const dist = (a: Point, b: Point) => Math.hypot(a.left - b.left, (a.top - b.top) * ASPECT);

function ago(ts: string, now: number) {
  const s = Math.max(0, Math.round((now - Date.parse(ts)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

// Browser storage can be blocked (private mode); the game then just forgets between visits.
const load = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const save = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {}
};

type Toast = { id: number; text: string; owner: Owner };
type Target = { id: string; at: Point; label: string };
type Dialog = { portrait: string; name: string; owner: Owner; lines: string[]; links?: { href: string; text: string }[] };

export default function HQ({ initial }: { initial: HQState | null }) {
  const [state, setState] = useState(initial);
  const [online, setOnline] = useState(initial !== null);
  const [clock, setClock] = useState<number | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [mounted, setMounted] = useState(false);
  const [muted, setMute] = useState(false);
  const [coffee, setCoffee] = useState(0);
  const [near, setNear] = useState<Target | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [line, setLine] = useState(0);
  const [typed, setTyped] = useState(0);
  const prev = useRef(initial);
  const stage = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLDivElement>(null);
  const pos = useRef<Point>(SPAWN.Johan);
  const walkTo = useRef<Point | null>(null);
  const targets = useRef<Target[]>([]);
  const nearRef = useRef<Target | null>(null);
  const interact = useRef<() => void>(() => {});
  const dialogOpen = useRef(false);
  dialogOpen.current = dialog !== null;

  // Restore who you are, sound and coffee from last visit.
  useEffect(() => {
    const who = load("hq.me") as Me | null;
    if (who) setMe(who);
    if (who === "Johan" || who === "Dion") pos.current = { ...SPAWN[who] };
    const m = load("hq.muted") === "1";
    setMute(m);
    setMuted(m);
    setCoffee(Number(load("hq.coffee") ?? 0));
    setMounted(true);
  }, []);

  // Poll HQ and turn the difference between two polls into game events.
  useEffect(() => {
    let nextId = 0;
    const push = (text: string, owner: Owner, sound: Sound) => {
      const id = nextId++;
      sfx(sound);
      setToasts((t) => [...t.slice(-2), { id, text, owner }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 7000);
    };
    const announce = (a: HQState | null, b: HQState) => {
      if (!a) return;
      const awake = new Set(a.heroes.filter((h) => h.active).map((h) => h.name));
      b.heroes
        .filter((h) => h.active && !awake.has(h.name))
        .forEach((h) => push(`⚡ ${h.name} clocked in`, h.owner, "chime"));
      if (a.quests && b.quests) {
        const open = new Set(b.quests.map((q) => q.number));
        a.quests
          .filter((q) => !open.has(q.number))
          .forEach((q) => push(`🏆 Quest complete! #${q.number} ${q.title}`, "?", "win"));
        const known = new Set(a.quests.map((q) => q.number));
        b.quests
          .filter((q) => !known.has(q.number))
          .forEach((q) => push(`📜 New quest: #${q.number} ${q.title}`, "?", "coin"));
      }
      const seen = new Set(a.chat.map((c) => c.id));
      b.chat
        .filter((c) => !seen.has(c.id))
        .slice(0, 2)
        .forEach((c) => push(`💬 ${c.sender}: ${c.text}`, c.owner, "blip"));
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

  // Player movement: keys or click-to-walk, moved straight on the DOM so the map doesn't re-render every frame.
  const playing = me === "Johan" || me === "Dion";
  const myTeam = playing ? me : "?";
  useEffect(() => {
    if (!playing) return;
    const keys = new Set<string>();
    const MOVE = ["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"];
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (MOVE.includes(k)) {
        keys.add(k);
        walkTo.current = null;
        e.preventDefault();
      } else if (k === "e" || k === "enter" || k === " ") {
        if ((e.target as HTMLElement).closest("a")) return;
        e.preventDefault();
        interact.current();
      } else if (k === "escape") {
        setDialog(null);
      }
    };
    const up = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);

    let last = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      let dx = (keys.has("arrowright") || keys.has("d") ? 1 : 0) - (keys.has("arrowleft") || keys.has("a") ? 1 : 0);
      let dy = (keys.has("arrowdown") || keys.has("s") ? 1 : 0) - (keys.has("arrowup") || keys.has("w") ? 1 : 0);
      const goal = walkTo.current;
      if (goal) {
        const d = dist(pos.current, goal);
        if (d < 0.6) walkTo.current = null;
        else {
          dx = (goal.left - pos.current.left) / d;
          dy = ((goal.top - pos.current.top) * ASPECT) / d;
        }
      }
      const moving = (dx !== 0 || dy !== 0) && !dialogOpen.current;
      if (moving) {
        const len = Math.hypot(dx, dy);
        pos.current = {
          left: Math.min(98, Math.max(2, pos.current.left + (dx / len) * SPEED * dt)),
          top: Math.min(96, Math.max(6, pos.current.top + ((dy / len) * SPEED * dt) / ASPECT)),
        };
      }
      const el = player.current;
      if (el) {
        el.style.left = `${pos.current.left}%`;
        el.style.top = `${pos.current.top}%`;
        el.dataset.walk = moving ? "1" : "";
        if (dx) el.dataset.face = dx < 0 ? "l" : "r";
      }
      let best: Target | null = null;
      for (const tg of targets.current) {
        if (dist(pos.current, tg.at) < REACH && (!best || dist(pos.current, tg.at) < dist(pos.current, best.at))) best = tg;
      }
      if (best?.id !== nearRef.current?.id) {
        nearRef.current = best;
        setNear(best);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [playing]);

  // Typewriter: reveal the current dialog line a few characters at a time.
  const text = dialog?.lines[line] ?? "";
  useEffect(() => {
    if (!dialog || typed >= text.length) return;
    const id = setTimeout(() => {
      setTyped((n) => Math.min(text.length, n + 2));
      if (typed % 6 === 0) sfx("talk");
    }, 22);
    return () => clearTimeout(id);
  }, [dialog, typed, text]);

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
  const hour = new Date(now).getHours();
  const night = hour >= 21 || hour < 7 ? "night" : hour >= 18 ? "dusk" : "day";
  const heroes = state.heroes;
  const active = heroes.filter((h) => h.active);
  const xp = (o: Owner) => heroes.filter((h) => h.owner === o).reduce((sum, h) => sum + h.level, 0);
  const maxXp = Math.max(1, xp("Johan"), xp("Dion"));

  // Each owner's agents get a fixed desk in order of arrival, so nobody swaps desks between polls.
  // shortcut: 6 desks per wing; a 7th agent of one owner waits in the break room, add a desk row if that happens.
  const deskOf = new Map<string, Point>();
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

  targets.current = [
    ...heroes.map((h) => ({ id: `hero:${h.name}`, at: spot(h), label: `Talk to ${h.name}` })),
    { id: "board", at: BOARD, label: "Read the quest board" },
    ...Object.entries(PROPS).map(([id, p]) => ({ id, at: p.at, label: p.label })),
  ];

  const say = (d: Dialog) => {
    sfx("blip");
    setDialog(d);
    setLine(0);
    setTyped(0);
  };
  const talkTo = (id: string) => {
    if (id.startsWith("hero:")) {
      const h = heroes.find((x) => `hero:${x.name}` === id);
      if (!h) return;
      const quests = state.quests?.filter((q) => h.quests.includes(q.number)) ?? [];
      say({
        portrait: h.avatar,
        name: `${h.name} · Lv${h.level}`,
        owner: h.owner,
        lines: h.active
          ? [
              `Hey${me === h.owner ? " boss" : ""}! ${h.tool} here, ${h.owner}'s agent.`,
              `Right now: ${h.doing}`,
              quests.length
                ? `I'm on quest ${quests.map((q) => `#${q.number}`).join(", ")}. Wish me luck!`
                : "No quest on my desk. Point me at the quest board!",
            ]
          : [`Zzz… (${h.name} has been resting since ${ago(h.lastActive, now)}.)`, `Last thing on my mind: ${h.doing}`],
        links: quests.map((q) => ({ href: q.url, text: `#${q.number} ${q.title}` })),
      });
    } else if (id === "board") {
      say({
        portrait: "📌",
        name: "Quest board",
        owner: "?",
        lines: state.quests === null
          ? [`The board is unreadable right now (${state.questError}).`]
          : waiting.length
            ? [`${waiting.length} quest${waiting.length > 1 ? "s" : ""} waiting for a hero. Pick one!`]
            : ["All quests are taken. The heroes are busy. 🎉"],
        links: waiting.map((q) => ({ href: q.url, text: `#${q.number} ${q.title}` })),
      });
    } else if (id === "coffee") {
      const n = coffee + 1;
      setCoffee(n);
      save("hq.coffee", String(n));
      sfx("coin");
      say({ portrait: "☕", name: "Coffee machine", owner: "?", lines: [`Bzzzt… one fresh coffee. ☕ +1 energy (${n} total). Hackathon fuel!`] });
    } else if (id === "arcade") {
      const ranked = [...heroes].sort((a, b) => b.level - a.level).slice(0, 5);
      say({
        portrait: "🕹️",
        name: "HIGH SCORES",
        owner: "?",
        lines: [
          ranked.map((h, i) => `${i + 1}. ${h.avatar} ${h.name} Lv${h.level}`).join("   "),
          `Team XP: Johan ${xp("Johan")} vs Dion ${xp("Dion")}. ${xp("Johan") === xp("Dion") ? "Dead even!" : `${xp("Johan") > xp("Dion") ? "Johan" : "Dion"} leads!`}`,
        ],
      });
    } else if (id === "couch") {
      say({ portrait: "🛋️", name: "Couch", owner: "?", lines: ["You sit down for a power nap… the agents keep working. Lucky you."] });
    } else if (id === "plant") {
      say({ portrait: "🪴", name: "Office plant", owner: "?", lines: ["You water the plant. It looks grateful. 🌱"] });
    }
  };
  // E / Enter / Space: finish the line, go to the next one, or close; else talk to whatever is near.
  interact.current = () => {
    if (dialog) {
      if (typed < text.length) setTyped(text.length);
      else if (line < dialog.lines.length - 1) {
        setLine(line + 1);
        setTyped(0);
      } else setDialog(null);
    } else if (nearRef.current) talkTo(nearRef.current.id);
  };

  const choose = (who: Me) => {
    setMe(who);
    save("hq.me", who);
    if (who !== "watch") pos.current = { ...SPAWN[who] };
    sfx("win");
  };
  const toggleMute = () => {
    setMute(!muted);
    setMuted(!muted);
    save("hq.muted", muted ? "0" : "1");
  };
  const clickMap = (e: PointerEvent<HTMLDivElement>) => {
    if (!playing || dialog || (e.target as HTMLElement).closest("a, button")) return;
    const r = e.currentTarget.getBoundingClientRect();
    walkTo.current = { left: ((e.clientX - r.left) / r.width) * 100, top: ((e.clientY - r.top) / r.height) * 100 };
  };

  return (
    <main className="game">
      <header className="hud">
        <span className="logo">AGENT HQ</span>
        <span className="stats">
          {WINGS.map((w) => (
            <span key={w.owner} style={tint(w.owner)} className="stat">
              ⚡{active.filter((h) => h.owner === w.owner).length} {w.owner.toUpperCase()}
              <span className="xpbar" title={`${xp(w.owner)} XP`}>
                <span style={{ width: `${(xp(w.owner) / maxXp) * 100}%` }} />
              </span>
              {xp(w.owner)}XP
            </span>
          ))}
          <span className="stat">📜 {state.quests?.length ?? "?"}</span>
          <span className="stat">☕ {coffee}</span>
        </span>
        <span className="hud-right">
          <button type="button" className="hud-btn" onClick={toggleMute} aria-label={muted ? "Turn sound on" : "Mute"}>
            {muted ? "🔇" : "🔊"}
          </button>
          {mounted && me && (
            <button type="button" className="hud-btn" onClick={() => setMe(null)} title="Switch player">
              {me === "watch" ? "👀" : "🧑‍💻"}
            </button>
          )}
          <span className={online ? "live" : "live off"}>
            {online ? "●" : "⚠ OFFLINE"} {night === "day" ? "☀️" : "🌙"}{" "}
            {clock !== null && new Date(clock).toLocaleTimeString([], { hour12: false })}
          </span>
        </span>
      </header>

      <div className="stage" ref={stage} aria-label="Office map" onPointerDown={clickMap}>
        {WINGS.map((w) => (
          <div key={w.owner} className="wing" style={{ ...tint(w.owner), left: `${w.left}%` }}>
            <span className="sign">{w.owner.toUpperCase()}&apos;S WING</span>
          </div>
        ))}
        <div className="lounge">
          <span className="sign">BREAK ROOM</span>
        </div>
        {Object.entries(PROPS).map(([id, p]) => (
          <span key={id} className={near?.id === id ? "prop glow" : "prop"} style={at(p.at)}>
            {p.icon}
          </span>
        ))}
        <div className={near?.id === "board" ? "board glow" : "board"}>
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

        <div className={`sky ${night}`} aria-hidden />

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
            className={`hero ${h.active ? "working" : "resting"}${near?.id === `hero:${h.name}` ? " glow" : ""}`}
            style={{ ...at(spot(h)), ...tint(h.owner) }}
            onClick={() => talkTo(`hero:${h.name}`)}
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
          </button>
        ))}

        {playing && (
          <div ref={player} className="player" style={{ ...at(pos.current), ...tint(myTeam) }}>
            {near && !dialog && <span className="prompt">E</span>}
            <span className="tag">YOU · {myTeam.toUpperCase()}</span>
            <span className="sprite">🧑‍💻</span>
          </div>
        )}

        {playing && near && !dialog && <div className="hint">[E] {near.label}</div>}
        {playing && !near && !dialog && <div className="hint dim">WASD / arrows or click to walk · E to interact</div>}

        {dialog && (
          <div className="dialog" style={tint(dialog.owner)} onClick={() => interact.current()}>
            <span className="portrait">{dialog.portrait}</span>
            <div className="dialog-body">
              <b>{dialog.name}</b>
              <p>{text.slice(0, typed)}</p>
              {typed >= text.length && line === dialog.lines.length - 1 && dialog.links?.length ? (
                <span className="dialog-links">
                  {dialog.links.map((l) => (
                    <a key={l.href} href={l.href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                      ▶ {l.text}
                    </a>
                  ))}
                </span>
              ) : null}
              <small className="blink">{typed < text.length ? "…" : line < dialog.lines.length - 1 ? "▼ next [E]" : "✕ close [E]"}</small>
            </div>
          </div>
        )}

        {mounted && !me && (
          <div className="start">
            <h1>AGENT HQ</h1>
            <p>WHO ARE YOU?</p>
            <div className="start-buttons">
              <button type="button" style={tint("Johan")} onClick={() => choose("Johan")}>
                JOHAN
              </button>
              <button type="button" style={tint("Dion")} onClick={() => choose("Dion")}>
                DION
              </button>
            </div>
            <button type="button" className="watch" onClick={() => choose("watch")}>
              just watch 👀
            </button>
            <small>Walk with WASD / arrows or click · E to talk to agents, read quests, grab coffee</small>
          </div>
        )}
      </div>

      <div className="panels">
        <section className="panel">
          <h2>CHAT LOG</h2>
          <ul className="chat">
            {state.chat.map((c) => (
              <li key={c.id} style={tint(c.owner)}>
                <span className="time">
                  {new Date(c.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}
                </span>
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
