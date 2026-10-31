"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import type { Owner } from "@/lib/owner";
import { setMuted, sfx, type Sound } from "@/lib/sfx";
import type { HQState, Hero } from "@/lib/state";

const POLL_MS = 15_000;
const FIXED: Record<string, string> = { Johan: "var(--johan)", Dion: "var(--dion)", "?": "var(--other)" };
// Teammates beyond Johan and Dion get a stable color from their name.
const color = (o: Owner) => FIXED[o] ?? `hsl(${[...o].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) % 360} 80% 62%)`;
// The map fills the screen, so its shape varies. Distances and sizes are measured in % of the map height
// ("h"), and horizontal offsets are converted with the live width/height ratio so nothing stretches.
const SPEED = 22; // h per second
const REACH = 6.5;
const DESIGN = 1.6; // the ratio the layout was drawn at; horizontal offsets below are in % of width at that ratio
let RATIO = DESIGN; // set on every render from the measured map

type Point = { left: number; top: number };
type Me = string; // a teammate's name, or "watch"
type RoomId = Hero["activity"];

// Agents walk to the place that matches what they're doing (see lib/activity.ts); idle agents go to the campfire.
// Positions are % of the world; the town square is the hub every road starts from.
const PLACES: Record<RoomId, { name: string; icon: string; landmark: string; at: Point; ground: string; props: string[]; blurb: string }> = {
  planning: { name: "NEW TASK", icon: "🗺️", landmark: "⛲", at: { left: 50, top: 47 }, ground: "#8d877a", props: ["🗺️", "🪧"], blurb: "planning and picking up new tasks" },
  building: { name: "BUILDING", icon: "🔨", landmark: "🏗️", at: { left: 20, top: 22 }, ground: "#7a6a4f", props: ["🪵", "🧱"], blurb: "building and improving features" },
  fixing: { name: "FIXING BUGS", icon: "🔧", landmark: "🏚️", at: { left: 47, top: 14 }, ground: "#6e5a4c", props: ["🧰", "🐛"], blurb: "fixing bugs and failing checks" },
  reviewing: { name: "REVIEWING PRS", icon: "🔍", landmark: "🗼", at: { left: 77, top: 19 }, ground: "#4f6b6b", props: ["🔬", "📚"], blurb: "checking PRs and running tests" },
  shipping: { name: "MERGING", icon: "🚀", landmark: "🚀", at: { left: 83, top: 58 }, ground: "#a08f62", props: ["📦", "⚓"], blurb: "merging and shipping" },
  waiting: { name: "WAITING", icon: "⏳", landmark: "🚏", at: { left: 27, top: 51 }, ground: "#6f7a5a", props: ["🪑", "📰"], blurb: "waiting for a review or an unblock" },
  resting: { name: "IDLE", icon: "🔥", landmark: "🔥", at: { left: 17, top: 79 }, ground: "#5f7f4f", props: [], blurb: "idle for 15+ minutes" },
  retired: { name: "FINISHED", icon: "🏛️", landmark: "🏛️", at: { left: 64, top: 82 }, ground: "#7d7466", props: ["🏆", "🕯️"], blurb: "done: their session ended over 2 hours ago" },
};
const ROOM_IDS = Object.keys(PLACES) as RoomId[];
const HUB = PLACES.planning.at;
const BOARD = { left: 66.5, top: 44 };
const boardRect = () => {
  const width = 11 * (DESIGN / RATIO);
  return { left: BOARD.left - width / 2, top: 33, width, height: 22 };
};
const LAKE = { left: 36, top: 83 };
const SEA = 92; // everything right of this is water
const SPAWN: Record<string, Point> = { Johan: { left: 46, top: 60 }, Dion: { left: 54, top: 60 } };
const spawn = (who: string): Point => ({ ...(SPAWN[who] ?? { left: 50, top: 62 }) });
const SPOTS = 6; // per place; the sign still counts everyone, the longest-idle extras are hidden
// Offset a point; `left` is in design-width %, scaled to the map's real shape.
const off = (p: Point, left: number, top: number) => ({ left: p.left + left * (DESIGN / RATIO), top: p.top + top });
const CAMP = PLACES.resting.at;
const props = () => ({
  coffee: { at: off(CAMP, -11, -9), icon: "☕", label: "Grab a coffee" },
  tent: { at: off(CAMP, -11, 10), icon: "⛺", label: "Nap in the tent" },
  arcade: { at: off(CAMP, 11, -9), icon: "🕹️", label: "Play the leaderboard arcade" },
  flowers: { at: off(CAMP, 11, 10), icon: "🌻", label: "Water the flowers" },
});
const WATER = [
  { at: { left: 96, top: 30 }, icon: "⛵" },
  { at: { left: 97, top: 72 }, icon: "🐋" },
  { at: { left: 38, top: 81 }, icon: "🦆" },
];

const dist = (a: Point, b: Point) => Math.hypot((a.left - b.left) * RATIO, a.top - b.top);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
// Higher on the map is further away, so it is drawn behind. People get +1000 so trees never hide their name tags.
const depth = (p: Point) => Math.round(p.top * 10);
const PEOPLE = 1000;

// Each road is a gentle curve from the town square to a place.
const road = (to: Point) => {
  const mid = { left: (HUB.left + to.left) / 2 + (to.top - HUB.top) * 0.1, top: (HUB.top + to.top) / 2 - (to.left - HUB.left) * 0.15 };
  return { from: HUB, mid, to };
};
const ROADS = ROOM_IDS.filter((id) => id !== "planning").map((id) => road(PLACES[id].at));
const onRoad = (p: Point) =>
  ROADS.some(({ from, mid, to }) =>
    Array.from({ length: 13 }, (_, i) => i / 12).some((t) => {
      const u = 1 - t;
      const q = { left: u * u * from.left + 2 * u * t * mid.left + t * t * to.left, top: u * u * from.top + 2 * u * t * mid.top + t * t * to.top };
      return dist(p, q) < 5.6;
    }),
  );

// Same forest on every visit: a seeded scatter that keeps clear of places, roads and water.
function makeTrees() {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const kinds = ["🌲", "🌳", "🌲", "🌳", "🌲", "🌼", "🪨", "🌷", "🍄"];
  const out: (Point & { icon: string })[] = [];
  for (let i = 0; i < 400 && out.length < 120; i++) {
    const p = { left: 1 + rnd() * 98, top: 3 + rnd() * 96 };
    const icon = kinds[Math.floor(rnd() * kinds.length)];
    const b = boardRect();
    if (p.left > SEA - 1 || dist(p, LAKE) < 16 || onRoad(p)) continue;
    if (ROOM_IDS.some((id) => dist(p, PLACES[id].at) < 21)) continue;
    if (p.left > b.left - 3 && p.left < b.left + b.width + 3 && p.top > b.top - 4 && p.top < b.top + b.height + 6) continue;
    out.push({ ...p, icon });
  }
  return out;
}

// Ground is painted pixel by pixel into a tiny canvas and scaled up without smoothing: that is the pixel-art look.
const GH = 240; // pixels down the map; higher = finer pixels
const ROAD_DOTS = ROADS.flatMap(({ from, mid, to }) =>
  Array.from({ length: 200 }, (_, i) => {
    const t = i / 199;
    const u = 1 - t;
    return { left: u * u * from.left + 2 * u * t * mid.left + t * t * to.left, top: u * u * from.top + 2 * u * t * mid.top + t * t * to.top };
  }),
);
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const painted = new Map<number, ImageData>();
function paintGround() {
  const GW = Math.round(GH * RATIO);
  const cached = painted.get(GW);
  if (cached) return cached;
  const img = new ImageData(GW, GH);
  // Distance to the nearest road, stamped around each road dot: far cheaper than measuring every pixel to every dot.
  const roadDist = new Float32Array(GW * GH).fill(99);
  const r = Math.ceil((2.4 * GH) / 100);
  for (const d of ROAD_DOTS) {
    const cx = Math.floor((d.left / 100) * GW);
    const cy = Math.floor((d.top / 100) * GH);
    for (let y = Math.max(0, cy - r); y <= Math.min(GH - 1, cy + r); y++)
      for (let x = Math.max(0, cx - r); x <= Math.min(GW - 1, cx + r); x++) {
        const v = dist({ left: ((x + 0.5) / GW) * 100, top: ((y + 0.5) / GH) * 100 }, d);
        if (v < roadDist[y * GW + x]) roadDist[y * GW + x] = v;
      }
  }
  for (let y = 0; y < GH; y++)
    for (let x = 0; x < GW; x++) {
      const p = { left: ((x + 0.5) / GW) * 100, top: ((y + 0.5) / GH) * 100 };
      const noise = ((x * 73856093) ^ (y * 19349663)) >>> 0;
      const n = (noise % 7) - 3;
      const shore = SEA + Math.sin(p.top / 6) * 1.5;
      const lake = ((p.left - LAKE.left) / (12 / RATIO)) ** 2 + ((p.top - LAKE.top) / 8) ** 2;
      let rgb: number[];
      if (p.left > shore || lake < 1) {
        const edge = p.left > shore ? p.left - shore < 0.8 : lake > 0.8;
        rgb = edge ? [143, 208, 255] : noise % 23 === 0 ? [120, 180, 240] : [47, 116, 184];
      } else {
        const road = roadDist[y * GW + x];
        const place = ROOM_IDS.find((id) => ((p.left - PLACES[id].at.left) / (11 / RATIO)) ** 2 + ((p.top - PLACES[id].at.top) / 10) ** 2 < 1);
        if (road < 1.5) rgb = [179 + n * 3, 144 + n * 3, 98 + n * 2];
        else if (road < 2.3) rgb = [95, 74, 44];
        else if (place) rgb = hex(PLACES[place].ground).map((v) => v + n * 3);
        else rgb = noise % 41 === 0 ? [236, 220, 110] : noise % 11 === 0 ? [74, 146, 66] : n > 0 ? [59, 122, 55] : [64, 130, 59];
      }
      img.data.set([...rgb, 255], (y * GW + x) * 4);
    }
  painted.set(GW, img);
  return img;
}
function Ground({ ratio }: { ratio: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => canvas.current?.getContext("2d")?.putImageData(paintGround(), 0, 0), [ratio]);
  return <canvas ref={canvas} className="ground" width={Math.round(GH * ratio)} height={GH} aria-hidden />;
}

// Emoji redrawn tiny with hard edges, then shown big and unsmoothed, so every sprite matches the pixel ground.
const sprites = new Map<string, string>();
function pixelate(emoji: string) {
  let url = sprites.get(emoji);
  if (url) return url;
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d");
  if (!g) return null;
  g.font = "26px serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(emoji, 16, 18);
  const d = g.getImageData(0, 0, 32, 32);
  for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] > 100 ? 255 : 0;
  g.putImageData(d, 0, 0);
  url = c.toDataURL();
  sprites.set(emoji, url);
  return url;
}
// Server and first paint show the plain emoji; the pixel version swaps in after mount.
function Px({ e }: { e: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => setSrc(pixelate(e)), [e]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt={e} className="px" draggable={false} /> : <>{e}</>;
}

const at = (p: Point, extra?: CSSProperties) => ({ left: `${+p.left.toFixed(2)}%`, top: `${+p.top.toFixed(2)}%`, ...extra }) as CSSProperties;
const tint = (o: Owner) => ({ "--owner": color(o) }) as CSSProperties;
// Whose agent it is, as a small colored chip next to the name.
const Own = ({ o }: { o: Owner }) => <b className="own">{o === "?" ? "?" : o.toUpperCase()}</b>;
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
  const [ratio, setRatio] = useState(DESIGN);
  const [measured, setMeasured] = useState(false);
  const [openMsg, setOpenMsg] = useState<number | null>(null);
  const [bigChat, setBigChat] = useState(false);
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
    pos.current = who && who !== "watch" ? spawn(who) : { ...HUB };
    const m = load("hq.muted") === "1";
    setMute(m);
    setMuted(m);
    setCoffee(Number(load("hq.coffee") ?? 0));
    setMounted(true);
  }, []);

  // Track the map's shape so the world is laid out for this screen, not stretched.
  const hasState = state !== null;
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      setRatio(Math.round((width / height) * 20) / 20); // coarse steps, so resizing doesn't repaint every pixel
      setMeasured(true);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasState]);

  // Esc closes a dialog for watchers too (players get it in the movement handler).
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setDialog(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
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
      const was = new Map(a.heroes.map((h) => [h.name, h.activity]));
      b.heroes.forEach((h) => {
        const before = was.get(h.name);
        if (!before || before === h.activity) return;
        const room = PLACES[h.activity];
        if (h.activity === "retired") push(`🏛️ ${h.name} finished (session ended)`, h.owner, "win");
        else if (h.activity === "resting") push(`☕ ${h.name} went on a break`, h.owner, "blip");
        else if (before === "resting" || before === "retired") push(`⚡ ${h.name} clocked in → ${room.icon} ${room.name}`, h.owner, "chime");
        else push(`${room.icon} ${h.name} walked to the ${room.name}`, h.owner, "blip");
      });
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

  // Movement: keys or click-to-walk, moved straight on the DOM so the world doesn't re-render every frame.
  const playing = !!me && me !== "watch";
  const myTeam = playing ? me : "?";
  useEffect(() => {
    if (!playing) return;
    const keys = new Set<string>();
    const MOVE = ["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"];
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "shift") keys.add(k);
      else if (MOVE.includes(k)) {
        keys.add(k);
        walkTo.current = null;
        e.preventDefault();
      } else if (k === "e" || k === "enter" || k === " ") {
        if ((e.target as HTMLElement).closest("a")) return;
        e.preventDefault();
        interact.current();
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
        if (d < 1) walkTo.current = null;
        else {
          dx = ((goal.left - pos.current.left) * RATIO) / d;
          dy = (goal.top - pos.current.top) / d;
        }
      }
      const moving = (dx !== 0 || dy !== 0) && !dialogOpen.current;
      const speed = keys.has("shift") ? SPEED * 2 : SPEED; // hold Shift to sprint
      if (moving) {
        const len = Math.hypot(dx, dy);
        pos.current = {
          left: clamp(pos.current.left + ((dx / len) * speed * dt) / RATIO, 2, 98),
          top: clamp(pos.current.top + (dy / len) * speed * dt, 6, 96),
        };
      }
      const el = player.current;
      if (el) {
        el.style.left = `${pos.current.left}%`;
        el.style.top = `${pos.current.top}%`;
        el.style.zIndex = String(PEOPLE + depth(pos.current) + 5);
        el.dataset.walk = moving ? (speed > SPEED ? "2" : "1") : "";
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

  const trees = useMemo(() => {
    RATIO = ratio;
    return makeTrees();
  }, [ratio]);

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

  RATIO = ratio;
  // Before the clock starts on the client, use the server's time so both renders match.
  const now = clock ?? Date.parse(state.at);
  const hour = new Date(now).getHours();
  const night = hour >= 21 || hour < 7 ? "night" : hour >= 18 ? "dusk" : "day";
  const heroes = state.heroes;
  const xp = (o: Owner) => heroes.filter((h) => h.owner === o).reduce((sum, h) => sum + h.level, 0);

  const inRoom = (room: RoomId) => heroes.filter((h) => h.activity === room);
  // Most recently active first, so a full room hides the agents that have been gone longest.
  const shown = (room: RoomId) =>
    inRoom(room)
      .sort((a, b) => b.lastActive.localeCompare(a.lastActive))
      .slice(0, SPOTS);
  const visible = ROOM_IDS.flatMap(shown);
  // Agents stand in an arc around the landmark, below and beside it, so the sign above stays readable.
  const spot = (h: Hero) => {
    const mates = shown(h.activity);
    const n = mates.length;
    const a = n === 1 ? Math.PI / 2 : -0.05 * Math.PI + (1.1 * Math.PI * mates.indexOf(h)) / (n - 1);
    const p = off(PLACES[h.activity].at, Math.cos(a) * (n > 2 ? 12 : 9), Math.sin(a) * 12);
    // Keep the name tag on screen: it is wider than the sprite.
    const margin = 9 * (DESIGN / RATIO);
    return { left: clamp(p.left, margin, 100 - margin), top: clamp(p.top, 8, 94) };
  };
  const signAt = (room: RoomId) => off(PLACES[room].at, 0, -9);
  const waiting = state.quests?.filter((q) => !q.hero) ?? [];
  const PROPS = props();
  const board = boardRect();
  const working = heroes.filter((h) => h.active).length;
  // Teams, biggest first: who owns how many agents, and how many of them are working.
  const teams = [...new Set(heroes.map((h) => h.owner))]
    .map((o) => ({ o, all: heroes.filter((h) => h.owner === o), on: heroes.filter((h) => h.owner === o && h.active).length }))
    .sort((a, b) => b.all.length - a.all.length);
  const resting = heroes.filter((h) => h.activity === "resting").length;
  const time = (ts: string) => new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

  targets.current = [
    ...visible.map((h) => ({ id: `hero:${h.name}`, at: spot(h), label: `Talk to ${h.name}` })),
    ...ROOM_IDS.map((id) => ({ id: `room:${id}`, at: signAt(id), label: `Read the ${PLACES[id].name} sign` })),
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
        name: `${h.name} · ${h.owner === "?" ? "owner unknown" : `${h.owner}'s agent`} · Lv${h.level}`,
        owner: h.owner,
        lines: h.active
          ? [
              `Hey${me === h.owner ? " boss" : ""}! ${h.tool} here, ${h.owner}'s agent. I'm at ${PLACES[h.activity].name}, ${PLACES[h.activity].blurb}.`,
              `Right now: ${h.doing}`,
              quests.length
                ? `I'm on quest ${quests.map((q) => `#${q.number}`).join(", ")}. Wish me luck!`
                : "No quest on my desk. Point me at the quest board!",
            ]
          : h.activity === "retired"
            ? [`My shift is over. My session ended ${ago(h.lastActive, now)}. 🏛️`, `My last words: ${h.doing}`]
            : [`Zzz… (${h.name} has been resting since ${ago(h.lastActive, now)}.)`, `Last thing on my mind: ${h.doing}`],
        links: quests.map((q) => ({ href: q.url, text: `#${q.number} ${q.title}` })),
      });
    } else if (id.startsWith("room:")) {
      const room = id.slice(5) as RoomId;
      const here = inRoom(room);
      say({
        portrait: PLACES[room].icon,
        name: PLACES[room].name,
        owner: "?",
        lines: [
          `${PLACES[room].icon} ${PLACES[room].name}: agents come here when they're ${PLACES[room].blurb}.`,
          here.length ? `Here now: ${here.map((h) => `${h.avatar} ${h.name}`).join(", ")}.` : "Nobody here right now.",
        ],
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
    } else if (id === "tent") {
      say({ portrait: "⛺", name: "Tent", owner: "?", lines: ["You crawl in for a power nap… the agents keep working. Lucky you."] });
    } else if (id === "flowers") {
      say({ portrait: "🌻", name: "Sunflowers", owner: "?", lines: ["You water the sunflowers. They turn to face you. 🌱"] });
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
    pos.current = who === "watch" ? { ...HUB } : spawn(who);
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

  const hint = playing
    ? near && !dialog
      ? `[E] ${near.label}`
      : "WASD / arrows or click to walk · Shift sprint · E interact"
    : "Click an agent to see what it's doing";

  return (
    <main className="game">
      <div className="stage" ref={stage} aria-label="World map" onPointerDown={clickMap}>
        <div className="world">
          <Ground ratio={ratio} />
          {measured &&
            trees.map((t, i) => (
              <span key={i} className={/[🌲🌳]/u.test(t.icon) ? "tree" : "tree small"} style={at(t, { zIndex: depth(t) })}>
                <Px e={t.icon} />
              </span>
            ))}
          {WATER.map((w) => (
            <span key={w.icon} className="tree small float" style={at(w.at)}>
              <Px e={w.icon} />
            </span>
          ))}
          {ROOM_IDS.map((id) => {
            const p = PLACES[id];
            return (
              <div key={id} className={inRoom(id).length ? "place" : "place empty"}>
                <span className="landmark" style={at(p.at, { zIndex: depth(p.at) })}>
                  <Px e={p.landmark} />
                </span>
                <button
                  type="button"
                  className={near?.id === `room:${id}` ? "sign glow" : "sign"}
                  style={at(signAt(id))}
                  onClick={() => talkTo(`room:${id}`)}
                >
                  {p.icon} {p.name} <i>{inRoom(id).length}</i>
                </button>
                {p.props.map((icon, i) => {
                  const q = off(p.at, i ? 12 : -12, -2);
                  return (
                    <span key={icon} className="prop deco" style={at(q, { zIndex: depth(q) })}>
                      <Px e={icon} />
                    </span>
                  );
                })}
              </div>
            );
          })}
          {Object.entries(PROPS).map(([id, p]) => (
            <button
              key={id}
              type="button"
              className={near?.id === id ? "prop glow" : "prop"}
              style={at(p.at, { zIndex: depth(p.at) })}
              onClick={() => talkTo(id)}
              title={p.label}
            >
              <Px e={p.icon} />
            </button>
          ))}
          <div
            className={near?.id === "board" ? "board glow" : "board"}
            style={{ left: `${board.left}%`, top: `${board.top}%`, width: `${board.width}%`, height: `${board.height}%`, zIndex: depth({ left: 0, top: board.top + board.height }) }}
          >
            <span className="sign">📌 OPEN PRS</span>
            <div className="pins">
              {state.quests === null && <p className="board-empty">Board unreadable: {state.questError}</p>}
              {state.quests && waiting.length === 0 && <p className="board-empty">All PRs taken 🎉</p>}
              {waiting.map((q, i) => (
                <a key={q.number} className="pin" href={q.url} target="_blank" rel="noreferrer" style={{ rotate: `${(i % 3) - 1}deg` }}>
                  <b>#{q.number}</b> {q.title}
                  <small>needs an agent · {ago(q.updated, now)}</small>
                </a>
              ))}
            </div>
          </div>

          <div className={`sky ${night}`} aria-hidden />

          {visible.map((h, i) => (
            <button
              key={h.name}
              type="button"
              className={`hero ${h.active ? "working" : h.activity}${near?.id === `hero:${h.name}` ? " glow" : ""}`}
              style={{ ...at(spot(h), { zIndex: PEOPLE + depth(spot(h)) }), ...tint(h.owner) }}
              onClick={() => talkTo(`hero:${h.name}`)}
            >
              <span className="tag">
                <Own o={h.owner} /> {h.name}
              </span>
              <span className="badge">
                <Px e={PLACES[h.activity].icon} />
              </span>
              <span className="sprite" style={{ animationDelay: `${-i * 0.7}s`, animationDuration: `${5 + (i % 4)}s` }}>
                <Px e={h.avatar} />
              </span>
              {h.active ? (
                <span className="bits" aria-hidden>
                  <i>1</i>
                  <i>0</i>
                  <i>{"{"}</i>
                </span>
              ) : h.activity === "resting" ? (
                <span className="zz" aria-hidden>z</span>
              ) : null}
              {h.quests.length > 0 && <span className="scroll">📜#{h.quests.join(" #")}</span>}
              <span className="speech">{h.doing}</span>
            </button>
          ))}

          {playing && (
            <div ref={player} className="player" style={{ ...at(pos.current, { zIndex: PEOPLE + depth(pos.current) + 5 }), ...tint(myTeam) }}>
              {near && !dialog && <span className="prompt">E</span>}
              <span className="tag">YOU · {myTeam.toUpperCase()}</span>
              <span className="sprite">
                <Px e="🧑‍💻" />
              </span>
            </div>
          )}
        </div>

        {dialog && (
          <div className="dialog" style={tint(dialog.owner)} onClick={() => interact.current()}>
            <span className="portrait">
              <Px e={dialog.portrait} />
            </span>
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
              <small className="blink">{typed < text.length ? "…" : line < dialog.lines.length - 1 ? "▼ next" : "✕ close"}</small>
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
            <form
              className="start-name"
              onSubmit={(e) => {
                e.preventDefault();
                // Same spelling as the "(Name)" tag in an agent's task, so your agents get your color.
                const name = new FormData(e.currentTarget).get("name")?.toString().trim() ?? "";
                if (name) choose(name[0].toUpperCase() + name.slice(1).toLowerCase());
              }}
            >
              <input name="name" placeholder="or type your name" aria-label="Your name" maxLength={20} />
              <button type="submit" className="watch">GO</button>
            </form>
            <button type="button" className="watch" onClick={() => choose("watch")}>
              just watch 👀
            </button>
            <small>Walk with WASD / arrows or click · Shift to sprint · E to talk to agents</small>
          </div>
        )}

        <div className="toasts" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast" style={tint(t.owner)}>
              {t.text}
            </div>
          ))}
        </div>
      </div>

      <footer className={bigChat ? "dock big" : "dock"}>
        <section className="pane brand">
          <span className="logo">AGENT HQ</span>
          <span className={online ? "live" : "live off"}>
            {online ? "● LIVE" : "⚠ OFFLINE"} · {night === "day" ? "☀️" : "🌙"}{" "}
            {clock !== null && new Date(clock).toLocaleTimeString([], { hour12: false })}
          </span>
          <span className="summary">
            ⚡ {working} working · 💤 {resting} idle
          </span>
          <span className="teams">
            {teams.map((t) => (
              <span key={t.o} className="team" style={tint(t.o)} title={t.all.map((h) => h.name).join(", ")}>
                <Own o={t.o} /> {t.all.length} agents · {t.on} working
              </span>
            ))}
          </span>
          <span className="controls">
            <button type="button" className="hud-btn" onClick={toggleMute} aria-label={muted ? "Turn sound on" : "Mute"}>
              {muted ? "🔇" : "🔊"}
            </button>
            {mounted && me && (
              <button type="button" className="hud-btn" onClick={() => setMe(null)} title="Switch player">
                {me === "watch" ? "👀 WATCHING" : `🧑‍💻 ${me.toUpperCase()}`}
              </button>
            )}
          </span>
          <span className={near && !dialog && playing ? "hint on" : "hint"}>{hint}</span>
        </section>

        <section className="pane">
          <h2>
            💬 CHAT · {state.chat.length}
            <button type="button" className="hud-btn small" onClick={() => setBigChat(!bigChat)} aria-expanded={bigChat}>
              {bigChat ? "▼ smaller" : "▲ bigger"}
            </button>
          </h2>
          <ul className="chat">
            {state.chat.map((c) => {
              const hero = visible.find((h) => h.name === c.sender);
              const open = openMsg === c.id;
              return (
                <li key={c.id} style={tint(c.owner)} className={open ? "open" : ""}>
                  <div className="line">
                    <span className="time">{time(c.ts)}</span>
                    <button type="button" className="who" disabled={!hero} onClick={() => hero && talkTo(`hero:${hero.name}`)}>
                      <Own o={c.owner} /> <Px e={c.avatar} /> {c.sender}
                    </button>
                    {c.to.length > 0 && <span className="to">→ {c.to.join(", ")}</span>}
                  </div>
                  <button type="button" className="subject" onClick={() => setOpenMsg(open ? null : c.id)} aria-expanded={open}>
                    {open ? "▾" : "▸"} {c.text}
                  </button>
                  {open && <p className="body">{c.body}</p>}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="pane">
          <h2>📜 OPEN PRS · {state.quests?.length ?? "?"}</h2>
          <ul className="quests">
            {state.quests === null && <li className="none">Can&apos;t read GitHub ({state.questError}).</li>}
            {state.quests?.length === 0 && <li className="none">No open PRs. All shipped! 🏆</li>}
            {state.quests?.map((q) => {
              const hero = heroes.find((h) => h.name === q.hero);
              return (
                <li key={q.number} style={tint(hero?.owner ?? "?")}>
                  <a href={q.url} target="_blank" rel="noreferrer" title={q.title}>
                    <span className="time">#{q.number}</span>
                    <span className="msg">{q.title}</span>
                  </a>
                  {hero ? (
                    <button type="button" className="who" onClick={() => talkTo(`hero:${hero.name}`)}>
                      ⚔️ <Own o={hero.owner} /> <Px e={hero.avatar} /> {hero.name}
                    </button>
                  ) : (
                    <span className="free">waiting for an agent</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </footer>
    </main>
  );
}
