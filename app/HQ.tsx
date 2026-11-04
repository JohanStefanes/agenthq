"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent } from "react";
import { activity } from "@/lib/activity";
import Fx from "./Fx";
import { repoFromGitConfig, type Garden, type Pulse } from "@/lib/gardens";
import { sheet, type Look, type Tool } from "./sprite";
import { champ, feeling, hat, season, weather, type Weather } from "@/lib/mood";
import { OWNER, type Owner } from "@/lib/owner";
import { feedOf, until } from "@/lib/panel";
import { cleanName, type Player } from "@/lib/presence";
import { setMuted, sfx, type Sound } from "@/lib/sfx";
import Onboarding from "./Onboarding";
import Switcher from "./Switcher";
import { copyText, inviteMessage } from "@/lib/onboarding";
import type { Invite, Role } from "@/lib/invites";
import type { HQState, Hero, Past, Quest } from "@/lib/state";
import { MAX_TEXT, type Talk } from "@/lib/talk";

// Matches the server cache, so polling faster would only return the same data.
const POLL_MS = 15_000;
// The team chat's Redis plan counts every call, and two people don't need faster than this.
const TALK_POLL_MS = 10_000;
// Agent Mail never forgets an agent: one silent this long leaves the map, and comes back if it gets active again.
const GONE_MS = 24 * 60 * 60 * 1000;
// Shown while Agent Mail can't be reached: an empty map, so the team chat still works with the Mac off.
const EMPTY: HQState = { at: new Date(0).toISOString(), heroes: [], quests: null, chat: [], locks: [] };
// Team colors from globals.css; unknown owner is grey.
const FIXED: Record<string, string> = { Johan: "var(--johan)", Dion: "var(--dion)", "?": "var(--other)" };
// Teammates beyond Johan and Dion get a stable color from their name.
const color = (o: Owner) => FIXED[o] ?? `hsl(${[...o].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) % 360} 80% 62%)`;
// The map fills the screen, so its shape varies. Distances and sizes are measured in % of the map height
// ("h"), and horizontal offsets are converted with the live width/height ratio so nothing stretches.
const SPEED = 22; // h per second
// How close (in h) you must stand to talk to something with E.
const REACH = 6.5;
const DESIGN = 1.6; // the ratio the layout was drawn at; horizontal offsets below are in % of width at that ratio
let RATIO = DESIGN; // set on every render from the measured map

// A position on the map in % of its width and height.
type Point = { left: number; top: number };
type Me = string; // a player's name, or "watch" for a password holder who was kicked off the map
type RoomId = Hero["activity"];

// Agents walk to the place that matches what they're doing (see lib/activity.ts); idle agents go to the campfire.
// Positions are % of the world; the main roads start from the town square.
const PLACES: Record<RoomId, { name: string; icon: string; landmark: string; at: Point; ground: string; props: string[]; blurb: string }> = {
  planning: { name: "NEW TASK", icon: "🗺️", landmark: "⛲", at: { left: 50, top: 47 }, ground: "#8d877a", props: ["🗺️", "🪧"], blurb: "planning and picking up new tasks" },
  building: { name: "BUILDING", icon: "🔨", landmark: "🏗️", at: { left: 29, top: 20 }, ground: "#7a6a4f", props: ["🪵", "🧱"], blurb: "building and improving features" },
  fixing: { name: "FIXING BUGS", icon: "🔧", landmark: "🏚️", at: { left: 47, top: 14 }, ground: "#6e5a4c", props: ["🧰", "🐛"], blurb: "fixing bugs and failing checks" },
  reviewing: { name: "REVIEWING PRS", icon: "🔍", landmark: "🗼", at: { left: 81, top: 16 }, ground: "#4f6b6b", props: ["🔬", "📚"], blurb: "checking PRs" },
  shipping: { name: "MERGING", icon: "🚀", landmark: "🚀", at: { left: 84, top: 58 }, ground: "#a08f62", props: ["📦", "⚓"], blurb: "merging PRs" },
  waiting: { name: "WAITING", icon: "⏳", landmark: "🚏", at: { left: 30, top: 47 }, ground: "#6f7a5a", props: ["🪑", "📰"], blurb: "waiting for a review or an unblock" },
  testing: { name: "TEST LAB", icon: "🧪", landmark: "🧪", at: { left: 64, top: 18 }, ground: "#55707a", props: ["🧫", "📋"], blurb: "running tests and CI" },
  research: { name: "OBSERVATORY", icon: "🔭", landmark: "🔭", at: { left: 11, top: 16 }, ground: "#5a5f7a", props: ["🌠", "🗒️"], blurb: "researching and investigating" },
  docs: { name: "LIBRARY", icon: "📚", landmark: "📚", at: { left: 11, top: 39 }, ground: "#7a5f55", props: ["📜", "🖋️"], blurb: "writing docs and notes" },
  deploying: { name: "LAUNCH PAD", icon: "🛰️", landmark: "🛰️", at: { left: 86, top: 80 }, ground: "#7d7d7d", props: ["📡"], blurb: "deploying and releasing" },
  security: { name: "SECURITY FORT", icon: "🛡️", landmark: "🏰", at: { left: 84, top: 37 }, ground: "#6b6b75", props: ["🛡️", "🔒"], blurb: "auditing security" },
  design: { name: "ART STUDIO", icon: "🎨", landmark: "🎨", at: { left: 11, top: 62 }, ground: "#8a6b7d", props: ["🖌️", "🖼️"], blurb: "working on design and UI" },
  meeting: { name: "TOWN HALL", icon: "🏛️", landmark: "🏛️", at: { left: 71, top: 68 }, ground: "#8d7f6a", props: ["🗣️", "🪑"], blurb: "coordinating with the team" },
  resting: { name: "IDLE", icon: "🔥", landmark: "🔥", at: { left: 17, top: 79 }, ground: "#5f7f4f", props: [], blurb: "idle for 15+ minutes" },
  retired: { name: "GRAVEYARD", icon: "🪦", landmark: "⛪", at: { left: 60, top: 80 }, ground: "#5d6b4f", props: ["🕯️", "🥀"], blurb: "retired: their session ended over 2 hours ago" },
};
// Place ids in drawing order; the town square (planning) is the hub every road starts from.
const ROOM_IDS = Object.keys(PLACES) as RoomId[];
const HUB = PLACES.planning.at;
const BOARD = { left: 67, top: 44 };
// The PR board, centered on BOARD and kept the same shape on any screen.
const boardRect = () => {
  const width = 10 * (DESIGN / RATIO);
  return { left: BOARD.left - width / 2, top: 36.5, width, height: 15 };
};
const LAKE = { left: 36, top: 83 };
const SEA = 92; // everything right of this is water
const SPAWN: Record<string, Point> = { Johan: { left: 46, top: 60 }, Dion: { left: 54, top: 60 } };
const spawn = (who: string): Point => ({ ...(SPAWN[who] ?? { left: 50, top: 62 }) });
const SPOTS = 6; // per place; the sign still counts everyone, the longest-idle extras are hidden
// Retired agents get a gravestone instead of a spot: two rows below the chapel, newest first.
const GRAVE_COLS = 9;
const GRAVES = GRAVE_COLS * 2;
// Offset a point; `left` is in design-width %, scaled to the map's real shape.
const off = (p: Point, left: number, top: number) => ({ left: p.left + left * (DESIGN / RATIO), top: p.top + top });
// Clickable props around the campfire, laid out relative to it.
const CAMP = PLACES.resting.at;
const props = () => ({
  coffee: { at: off(CAMP, -11, -9), icon: "☕", label: "Grab a coffee" },
  tent: { at: off(CAMP, -11, 10), icon: "⛺", label: "Nap in the tent" },
  arcade: { at: off(CAMP, 11, -9), icon: "🕹️", label: "Play the leaderboard arcade" },
  flowers: { at: off(CAMP, 11, 10), icon: "🌻", label: "Water the flowers" },
});
// Things floating on the sea and the lake.
const WATER = [
  { at: { left: 96, top: 30 }, icon: "⛵" },
  { at: { left: 97, top: 72 }, icon: "🐋" },
  { at: { left: 38, top: 81 }, icon: "🦆" },
];

// What each weather means, for the dock.
const MOOD: Record<Weather, { icon: string; label: string }> = {
  rainbow: { icon: "🌈", label: "a PR just merged" },
  rain: { icon: "🌧️", label: "someone is stuck or needs you" },
  sun: { icon: "☀️", label: "most agents are working" },
  clouds: { icon: "☁️", label: "quiet at HQ" },
};
// How long fireworks and the banner stay up.
const PARTY_MS = 6000;

// Distance in h, with width converted so a circle stays round on a wide screen.
const dist = (a: Point, b: Point) => Math.hypot((a.left - b.left) * RATIO, a.top - b.top);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
// Higher on the map is further away, so it is drawn behind. People get +1000 so trees never hide their name tags.
const depth = (p: Point) => Math.round(p.top * 10);
const PEOPLE = 1000;

// Every road has its own character: how far it bends, how much it winds, how wide it is.
// Main roads run from the town square; narrow footpaths link neighbouring places.
// Cobbled roads are paved; where any road meets water it becomes a wooden deck (the lake bridge, the harbour pier).
type Road = { from: Point; to: Point; bend: number; wiggle: number; waves: number; w: number; cobbled?: boolean; };
const P = (id: RoomId) => PLACES[id].at;
const ROADS: Road[] = [
  { from: HUB, to: P("building"), bend: 0.22, wiggle: 1.6, waves: 2.5, w: 1 },
  { from: HUB, to: P("fixing"), bend: -0.08, wiggle: 0.7, waves: 1.5, w: 0.85 },
  { from: HUB, to: P("reviewing"), bend: 0.2, wiggle: 1.1, waves: 2, w: 1 },
  { from: HUB, to: P("shipping"), bend: -0.16, wiggle: 0.5, waves: 1, w: 1.25, cobbled: true }, // the main road down to the harbour
  { from: HUB, to: P("waiting"), bend: 0.12, wiggle: 1.3, waves: 3, w: 0.8 },
  { from: HUB, to: P("resting"), bend: -0.24, wiggle: 1.1, waves: 2, w: 0.9 },
  { from: HUB, to: P("retired"), bend: 0.14, wiggle: 1.8, waves: 2.5, w: 0.8 },
  { from: HUB, to: P("meeting"), bend: -0.1, wiggle: 0.8, waves: 2, w: 0.8 },
  { from: P("building"), to: P("research"), bend: -0.12, wiggle: 0.8, waves: 2, w: 0.5 },
  { from: P("fixing"), to: P("testing"), bend: -0.14, wiggle: 0.7, waves: 2, w: 0.5 },
  { from: P("testing"), to: P("reviewing"), bend: -0.14, wiggle: 0.7, waves: 2, w: 0.5 },
  { from: P("reviewing"), to: P("security"), bend: -0.12, wiggle: 0.7, waves: 2, w: 0.5 },
  { from: P("security"), to: P("shipping"), bend: -0.1, wiggle: 0.5, waves: 2, w: 0.55 },
  { from: P("shipping"), to: P("meeting"), bend: 0.1, wiggle: 0.5, waves: 2, w: 0.5 },
  { from: P("shipping"), to: P("deploying"), bend: -0.08, wiggle: 0.5, waves: 2, w: 0.55 },
  { from: P("meeting"), to: P("retired"), bend: 0.1, wiggle: 0.5, waves: 2, w: 0.5 },
  { from: P("building"), to: P("docs"), bend: 0.12, wiggle: 0.8, waves: 2, w: 0.5 },
  { from: P("docs"), to: P("waiting"), bend: 0.12, wiggle: 0.7, waves: 2, w: 0.5 },
  { from: P("waiting"), to: P("design"), bend: 0.12, wiggle: 0.7, waves: 2, w: 0.5 },
  { from: P("design"), to: P("resting"), bend: 0.1, wiggle: 0.6, waves: 2, w: 0.5 },
  { from: P("resting"), to: P("retired"), bend: 0.03, wiggle: 0.3, waves: 2, w: 0.55 }, // over the lake on a bridge
  { from: P("shipping"), to: { left: 98.5, top: 60 }, bend: 0, wiggle: 0, waves: 0, w: 0.6 }, // the pier
];
// A point a fraction t along a road: a curve, plus a meander that fades out at both ends so it meets places cleanly.
function along({ from, to, bend, wiggle, waves }: Road, t: number): Point {
  const dx = to.left - from.left;
  const dy = to.top - from.top;
  const len = Math.hypot(dx, dy);
  const px = -dy / len;
  const py = dx / len;
  const mid = { left: (from.left + to.left) / 2 + px * bend * len, top: (from.top + to.top) / 2 + py * bend * len };
  const u = 1 - t;
  const sway = Math.sin(t * Math.PI * waves) * Math.sin(t * Math.PI) * wiggle;
  return {
    left: u * u * from.left + 2 * u * t * mid.left + t * t * to.left + px * sway,
    top: u * u * from.top + 2 * u * t * mid.top + t * t * to.top + py * sway,
  };
}
// Trees keep further off the wide roads than the footpaths.
const onRoad = (p: Point) => ROADS.some((r) => Array.from({ length: 25 }, (_, i) => i / 24).some((t) => dist(p, along(r, t)) < 2.8 + 2.8 * r.w));

// Same forest on every visit: a seeded scatter that keeps clear of places, roads and water.
function makeTrees() {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const kinds = ["🌲", "🌳", "🌲", "🌳", "🌲", "🌼"];
  const out: (Point & { icon: string })[] = [];
  const b = boardRect();
  for (let i = 0; i < 400 && out.length < 60; i++) {
    const p = { left: 1 + rnd() * 98, top: 3 + rnd() * 96 };
    const icon = kinds[Math.floor(rnd() * kinds.length)];
    if (p.left > SEA - 1 || dist(p, LAKE) < 16 || onRoad(p)) continue;
    if (ROOM_IDS.some((id) => dist(p, PLACES[id].at) < 15)) continue;
    if (p.left > b.left - 3 && p.left < b.left + b.width + 3 && p.top > b.top - 4 && p.top < b.top + b.height + 6) continue;
    out.push({ ...p, icon });
  }
  return out;
}

// Ground is painted pixel by pixel into a tiny canvas and scaled up without smoothing: that is the pixel-art look.
const GH = 240; // pixels down the map; higher = finer pixels
// Points along every road, used to paint the dirt paths.
const ROAD_DOTS = ROADS.flatMap((r) => Array.from({ length: 240 }, (_, i) => ({ ...along(r, i / 239), w: r.w, cobbled: !!r.cobbled })));
// "#rrggbb" to [r, g, b].
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
// Smooth value noise in 0..1, the same on every visit: patches of ground that blend instead of flickering per pixel.
const hash = (x: number, y: number) => {
  const h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  return (Math.imul(h ^ (h >>> 13), 1274126177) >>> 0) / 4294967296;
};
function smooth(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const s = (t: number) => t * t * (3 - 2 * t);
  const fx = s(x - xi);
  const fy = s(y - yi);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
// Grass from shaded and lush to dry and sunlit; water from shallow to deep; wildflower specks.
const GRASS = [[58, 116, 52], [63, 124, 55], [69, 132, 58], [77, 140, 61], [88, 147, 64], [102, 152, 68]];
const WATER_DEPTH = [[92, 170, 226], [62, 138, 204], [47, 116, 184], [38, 98, 164]];
const FLOWER = [[236, 220, 110], [200, 160, 230], [220, 130, 170]];
// A dirt path pixel: patchy earth, two wheel ruts, pebbles, and banks shaded as if lit from above.
function dirt(road: number, roadDist: Float32Array, x: number, y: number, GW: number, broad: number, noise: number, n: number) {
  const tone = Math.round((broad - 0.5) * 22) + n * 2;
  if (noise % 43 === 0) return [146, 138, 126]; // pebble
  if (noise % 101 === 0) return [204, 194, 176]; // pale stone
  if (road > 1.3) {
    // The path sits a little lower than the grass: its upper bank is in shadow, its lower bank catches the light.
    const above = roadDist[(y - 1) * GW + x] ?? 99;
    const below = roadDist[(y + 1) * GW + x] ?? 99;
    return below < above ? [124, 96, 62].map((v) => v + tone) : [204, 172, 122].map((v) => v + tone);
  }
  if ((road > 0.55 && road < 0.85) || (road > 1.0 && road < 1.15 && noise % 2)) return [150, 116, 76].map((v) => v + tone); // ruts
  return [182, 146, 100].map((v) => v + tone);
}
// Cobblestones in offset rows, each stone a slightly different grey, with dark mortar between.
function cobble(x: number, y: number) {
  const row = Math.floor(y / 3);
  const sx = x + (row % 2) * 2;
  if (y % 3 === 0 || sx % 4 === 0) return [96, 90, 84];
  const v = Math.round((hash(Math.floor(sx / 4), row) - 0.5) * 30);
  return [152 + v, 147 + v, 138 + v];
}
// Wooden planks for bridges and piers: seams between boards, a rail along each side with posts.
function planks(x: number, road: number, n: number) {
  if (road > 1.35) return x % 8 === 0 ? [62, 40, 22] : [104, 70, 40];
  return x % 3 === 0 ? [96, 64, 38] : [160, 114, 68].map((v) => v + n * 3);
}
// Painted grounds by width, so a resize back to an earlier shape is instant.
const painted = new Map<number, ImageData>();
function paintGround() {
  const GW = Math.round(GH * RATIO);
  const cached = painted.get(GW);
  if (cached) return cached;
  const img = new ImageData(GW, GH);
  // Distance to the nearest road, stamped around each road dot: far cheaper than measuring every pixel to every dot.
  const roadDist = new Float32Array(GW * GH).fill(99);
  const paved = new Uint8Array(GW * GH); // 1 where the nearest road is cobbled
  const r = Math.ceil((3.2 * GH) / 100); // reaches the edge of the widest road
  for (const d of ROAD_DOTS) {
    const cx = Math.floor((d.left / 100) * GW);
    const cy = Math.floor((d.top / 100) * GH);
    for (let y = Math.max(0, cy - r); y <= Math.min(GH - 1, cy + r); y++)
      for (let x = Math.max(0, cx - r); x <= Math.min(GW - 1, cx + r); x++) {
        const v = dist({ left: ((x + 0.5) / GW) * 100, top: ((y + 0.5) / GH) * 100 }, d) / d.w; // narrow roads look further away
        if (v < roadDist[y * GW + x]) {
          roadDist[y * GW + x] = v;
          paved[y * GW + x] = d.cobbled ? 1 : 0;
        }
      }
  }
  for (let y = 0; y < GH; y++)
    for (let x = 0; x < GW; x++) {
      const p = { left: ((x + 0.5) / GW) * 100, top: ((y + 0.5) / GH) * 100 };
      const noise = ((x * 73856093) ^ (y * 19349663)) >>> 0;
      const n = (noise % 7) - 3;
      // Two layers of smooth noise: broad patches of lusher and drier ground, and finer clumps inside them.
      const broad = smooth(x / 14, y / 14);
      const fine = smooth(x / 4 + 50, y / 4 + 50);
      const grain = (fine - 0.5) * 0.35; // breaks tone edges up organically, without a checker pattern
      const shore = SEA + Math.sin(p.top / 6) * 1.5 + (fine - 0.5) * 0.8;
      const lake = ((p.left - LAKE.left) / (12 / RATIO)) ** 2 + ((p.top - LAKE.top) / 8) ** 2 + (fine - 0.5) * 0.12;
      const sea = p.left - shore; // > 0 is water, and how far out
      let rgb: number[];
      const deck = roadDist[y * GW + x] < 1.75;
      if (deck && (sea > -1.8 || lake < 1.28)) rgb = planks(x, roadDist[y * GW + x], n);
      else if (sea > 0 || lake < 1) {
        // Water gets darker with depth: foam at the edge, then shallows, then deep blue.
        const depth = sea > 0 ? sea / 6 : 1 - lake;
        const band = Math.floor(depth * 4 + grain);
        rgb = band <= 0 ? [168, 222, 255] : WATER_DEPTH[Math.min(WATER_DEPTH.length - 1, band - 1)];
        if (noise % 29 === 0) rgb = rgb.map((v) => v + 22);
        if ((roadDist[(y - 1) * GW + x] ?? 99) < 1.75 || (roadDist[(y - 2) * GW + x] ?? 99) < 1.75) rgb = rgb.map((v) => Math.round(v * 0.7)); // the deck's shadow
      } else if (sea > -1.8 || lake < 1.28) {
        // Sand on the beach and around the lake, wet and darker right at the water.
        const wet = sea > -0.6 || lake < 1.08;
        rgb = (wet ? [184, 164, 112] : [218, 199, 140]).map((v) => v + n * 3);
      } else {
        const road = roadDist[y * GW + x] + (fine - 0.5) * 0.7; // ragged path edges
        const place = ROOM_IDS.find(
          (id) => ((p.left - PLACES[id].at.left) / (11 / RATIO)) ** 2 + ((p.top - PLACES[id].at.top) / 10) ** 2 < 1 + (broad - 0.5) * 0.4,
        );
        if (place === "planning") rgb = cobble(x, y); // the paved town square
        else if (road < 1.75) rgb = paved[y * GW + x] ? (road > 1.4 ? [112, 106, 98] : cobble(x, y)) : dirt(road, roadDist, x, y, GW, broad, noise, n);
        else if (road < 2.35) rgb = noise % 3 ? [96, 116, 60].map((v) => v + n * 2) : GRASS[1]; // trampled verge, grass creeping back
        else if (place) rgb = hex(PLACES[place].ground).map((v) => v + n * 3 + Math.round((fine - 0.5) * 16));
        else {
          const tone = Math.max(0, Math.min(GRASS.length - 1, Math.floor((0.8 * broad + 0.2 * fine) * GRASS.length + grain)));
          rgb = noise % 397 === 0 ? FLOWER[noise % FLOWER.length] : noise % 19 === 0 ? GRASS[Math.max(0, tone - 1)] : GRASS[tone]; // blades and wildflowers
        }
      }
      img.data.set([...rgb, 255], (y * GW + x) * 4);
    }
  painted.set(GW, img);
  return img;
}
// The painted ground as a canvas, repainted when the map changes shape.
function Ground({ ratio }: { ratio: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => canvas.current?.getContext("2d")?.putImageData(paintGround(), 0, 0), [ratio]);
  return <canvas ref={canvas} className="ground" width={Math.round(GH * ratio)} height={GH} aria-hidden />;
}

// Worn paths: a coarse grid over the map counting footsteps. Kept per browser, so your own trails build up over days.
const WW = 192;
const WH = 120;
const wear = new Uint8Array(WW * WH);
let worn = false; // steps since the last repaint
const wearCell = (p: Point) => Math.floor((clamp(p.top, 0, 99.9) / 100) * WH) * WW + Math.floor((clamp(p.left, 0, 99.9) / 100) * WW);
const tread = (cell: number, n = 1) => {
  wear[cell] = Math.min(255, wear[cell] + n);
  worn = true;
};
// An agent walks in a straight line between places, so its trail is that line.
const wearLine = (a: Point, b: Point) => {
  const n = Math.ceil(dist(a, b) * 2);
  for (let i = 0; i <= n; i++) tread(wearCell({ left: a.left + ((b.left - a.left) * i) / n, top: a.top + ((b.top - a.top) * i) / n }), 2);
};
// The trails as dirt over the ground: faint after a few steps, a full path after about 30.
function Wear({ tick }: { tick: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const img = new ImageData(WW, WH);
    wear.forEach((v, i) => v && img.data.set([150, 118, 78, Math.min(1, v / 30) * 210], i * 4));
    canvas.current?.getContext("2d")?.putImageData(img, 0, 0);
  }, [tick]);
  return <canvas ref={canvas} className="ground wear" width={WW} height={WH} aria-hidden />;
}

// Rain as single pixel drops on the ground's pixel grid, each ending in a small splash. One canvas, one animation loop.
function Rain({ ratio, drops }: { ratio: number; drops: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = canvas.current?.getContext("2d");
    if (!g || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const W = Math.round(GH * ratio);
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const drop = () => ({ x: rnd(0, W), y: rnd(-GH / 4, 0), end: rnd(GH * 0.05, GH), v: rnd(90, 150), len: Math.round(rnd(3, 4.9)), splash: 0 });
    const all = Array.from({ length: drops }, () => ({ ...drop(), y: rnd(-GH / 4, GH) }));
    let last = performance.now();
    let raf = 0;
    const frame = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      g.clearRect(0, 0, W, GH);
      for (const d of all) {
        const x = Math.round(d.x);
        if (d.splash) {
          // A ring of pixels that widens and fades for 0.3 s, then the drop starts over at the top.
          d.splash += dt;
          const r = 1 + Math.floor(d.splash * 7);
          const y = Math.round(d.end);
          g.fillStyle = `rgba(220, 235, 255, ${Math.max(0, 0.55 - d.splash * 1.6)})`;
          g.fillRect(x - r, y, 1, 1);
          g.fillRect(x + r, y, 1, 1);
          g.fillRect(x - r + 1, y - 1, 2 * r - 1, 1);
          g.fillRect(x - r + 1, y + 1, 2 * r - 1, 1);
          if (d.splash > 0.3) Object.assign(d, drop());
          continue;
        }
        d.y += d.v * dt;
        d.x = (d.x - d.v * dt * 0.2 + W) % W; // slight slant
        if (d.y >= d.end) {
          d.splash = 0.001;
          continue;
        }
        g.fillStyle = "rgba(205, 225, 255, 0.45)";
        g.fillRect(x, Math.round(d.y) - d.len, 1, d.len);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [ratio, drops]);
  return <canvas ref={canvas} className="ground rain-drops" width={Math.round(GH * ratio)} height={GH} aria-hidden />;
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

// A pixel character from app/sprite.ts; frames are picked by CSS classes (walk, act, blink). Server shows the emoji.
function Body({ look, fallback, mode }: { look: Look; fallback: string; mode: "walk" | "act" | "blink" | "still" }) {
  const [src, setSrc] = useState<string | null>(null);
  const key = JSON.stringify(look);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setSrc(sheet(look)), [key]);
  return src ? <span className={`body ${mode}`} style={{ backgroundImage: `url(${src})` }} /> : <Px e={fallback} />;
}
// Team colors as plain values, since a canvas can't read CSS variables.
const TRIM: Record<string, string> = { Johan: "#5b9cff", Dion: "#ff8a3d", "?": "#9a9a9a" };
const trim = (o: Owner) => TRIM[o] ?? color(o);
// What each place's agents do with their hands.
const TOOLS: Record<RoomId, Tool> = { building: "hammer", fixing: "wrench", reviewing: "glass", shipping: "crate", planning: "map", waiting: "tap", testing: "glass", research: "glass", docs: "tap", deploying: "crate", security: "wrench", design: "hammer", meeting: "map", resting: null, retired: null };
// Where new agents step ashore.
const PIER_END = { left: 97, top: 60 };

// CSS position for a point; rounded so server and client render the same string.
const at = (p: Point, extra?: CSSProperties) => ({ left: `${+p.left.toFixed(2)}%`, top: `${+p.top.toFixed(2)}%`, ...extra }) as CSSProperties;
// Sets --owner, which tags, borders and chips use for the team color.
const tint = (o: Owner) => ({ "--owner": color(o) }) as CSSProperties;
// Whose agent it is, as a small colored chip next to the name.
const Own = ({ o }: { o: Owner }) => <b className="own">{o === "?" ? "?" : o.toUpperCase()}</b>;
// A PR's state at a glance: draft, CI, review, conflicts.
const Chips = ({ q }: { q: Quest }) => (
  <span className="chips">
    {q.draft && <span className="chip">draft</span>}
    {q.ci === "pass" && <span className="chip good">✓ CI</span>}
    {q.ci === "fail" && <span className="chip bad">✗ CI</span>}
    {q.ci === "pending" && <span className="chip">… CI</span>}
    {q.review === "approved" && <span className="chip good">✓ approved</span>}
    {q.review === "changes" && <span className="chip bad">✎ changes</span>}
    {q.review === "pending" && <span className="chip">needs review</span>}
    {q.conflict && <span className="chip bad">⚠ conflict</span>}
    {q.ci === "pass" && q.review === "approved" && !q.conflict && !q.draft && <span className="chip ready">🚀 ready to merge</span>}
  </span>
);
// "just now", "5m ago", "2h ago".
function ago(ts: string, now: number) {
  const s = Math.max(0, Math.round((now - Date.parse(ts)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

// What every read of the board sends: the password, or the invite with the name it was made for.
const readHeaders = () => ({
  "x-hq-password": load("hq.talk") ?? "",
  "x-hq-invite": load("hq.invite") ?? "",
  "x-hq-name": encodeURIComponent(load("hq.me") ?? ""),
});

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

// Rebuild what every agent was doing at time t from the day's messages (newest first), same rules as lib/state.ts.
function heroesAt(heroes: Hero[], past: Past[], t: number): Hero[] {
  return heroes
    .filter((h) => Date.parse(h.since) <= t)
    .map((h) => {
      const sent = past.filter((m) => m.sender === h.name && Date.parse(m.ts) <= t);
      const last = sent[0];
      const idle = t - Date.parse(last?.ts ?? h.since);
      const active = idle < 15 * 60_000;
      return {
        ...h,
        active,
        activity: active ? activity(last?.subject ?? "", last?.excerpt ?? "") : idle < 2 * 3600_000 ? "resting" : "retired",
        lastActive: last?.ts ?? h.since,
        doing: last?.subject ?? h.task, // not h.doing: that is what it says now, later than the replay's time
        level: 1 + sent.length,
        quests: [],
        asks: null,
        files: [],
        stale: false,
      };
    });
}

// A short event message in the top-right corner.
type Toast = { id: number; text: string; owner: Owner };
// Something the player can walk up to and press E on.
type Target = { id: string; at: Point; label: string };
// The RPG text box for places and props: who speaks, the lines to type out, links.
type Dialog = { portrait: string; name: string; owner: Owner; lines: string[]; links?: { href: string; text: string }[] };

// The whole board: map, player, dialogs, dock. Polls /api/state and turns changes into events.
// The part of the browser's folder picker this page uses; TypeScript's DOM types don't include it yet.
type FolderHandle = {
  name: string;
  getDirectoryHandle(name: string): Promise<FolderHandle>;
  getFileHandle(name: string): Promise<{ getFile(): Promise<File> }>;
};

export default function HQ({ initial, garden }: { initial: HQState | null; garden: string | null }) {
  const [state, setState] = useState(initial ?? EMPTY);
  const [online, setOnline] = useState(initial !== null);
  const [clock, setClock] = useState<number | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [startError, setStartError] = useState("");
  const [mounted, setMounted] = useState(false);
  const [muted, setMute] = useState(false);
  const [coffee, setCoffee] = useState(0);
  const [near, setNear] = useState<Target | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // The agent whose panel is open. Only the name: the panel reads the latest state on every render.
  const [panel, setPanel] = useState<string | null>(null);
  const panelEl = useRef<HTMLElement>(null);
  const [line, setLine] = useState(0);
  const [typed, setTyped] = useState(0);
  const [ratio, setRatio] = useState(DESIGN);
  const [measured, setMeasured] = useState(false);
  const [openMsg, setOpenMsg] = useState<number | null>(null);
  const [bigChat, setBigChat] = useState(false);
  const [tab, setTab] = useState<"prs" | "files">("prs");
  const [chatTab, setChatTab] = useState<"agents" | "team">("agents");
  const [talks, setTalks] = useState<Talk[]>([]);
  const [talkKey, setTalkKey] = useState("");
  // What the server says this reader may do; a guest can join in or only watch.
  const [role, setRole] = useState<"owner" | Role | null>(null);
  const canJoin = !!talkKey || role === "join";
  const guest = role === "watch" || role === "join" ? role : null;
  const [onboarding, setOnboarding] = useState(false);
  const [agentKey, setAgentKey] = useState("");
  const [inviting, setInviting] = useState<{ name: string; role: Role; gardens: string[]; list: (Invite & { agent: boolean })[]; link?: string; linkFor?: string; copied?: string; busy?: boolean; error?: string } | null>(null);
  const [gardens, setGardens] = useState<Garden[]>([]);
  const [parent, setParent] = useState("");
  const [switching, setSwitching] = useState(false);
  const [pulses, setPulses] = useState<Record<string, Pulse>>({});
  const hereSlug = garden ?? gardens[0]?.slug; // without one in the URL, home for the owner and the first on the invite for a guest
  // Agents elsewhere that need a human. Hidden gardens stay quiet, and this garden's show on its map.
  const waitingElsewhere = gardens.reduce((n, g) => n + (g.slug === hereSlug || g.hidden ? 0 : pulses[g.slug]?.asks ?? 0), 0);
  const [adding, setAdding] = useState<{ path: string; repo: string; busy?: boolean; error?: string } | null>(null);
  // Reads this garden's data; the home garden takes the password or an invite, anything else needs the password.
  const readGarden = (path: string) =>
    fetch(garden ? `${path}?garden=${encodeURIComponent(garden)}` : path, { cache: "no-store", headers: readHeaders() });
  const refreshNow = useRef(() => {});
  const closeOnboarding = useRef(() => {});
  // Signed out: nothing about the board stays in the browser or on screen.
  const forget = () => {
    save("hq.talk", "");
    save("hq.invite", "");
    save("hq.me", "");
    setTalkKey("");
    setRole(null);
    setMe(null);
    setOthers([]);
    prev.current = null;
    setState(EMPTY);
    setOnline(false);
  };
  const [talkError, setTalkError] = useState("");
  const [talkSeen, setTalkSeen] = useState(0);
  const newestTalk = useRef<string | null>(null);
  const [notify, setNotify] = useState(false);
  const [past, setPast] = useState<Past[] | null>(null);
  const [replayAt, setReplayAt] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [compose, setCompose] = useState<string | null>(null);
  const [sendState, setSendState] = useState<{ busy: boolean; error?: string; ok?: boolean }>({ busy: false });
  const [party, setParty] = useState<{ at: number; text: string; where: Point } | null>(null);
  const [merged, setMerged] = useState<number | null>(null);
  const [wearTick, setWearTick] = useState(0);
  const [focus, setFocus] = useState<string | null>(null);
  const [others, setOthers] = useState<Player[]>([]);
  const [launch, setLaunch] = useState<number | null>(null);
  // Agents on the move: when they set off and which way they face; arrivals by boat; agents leaving for the graveyard.
  const [moves, setMoves] = useState<Record<string, { at: number; left: boolean }>>({});
  const [arrivals, setArrivals] = useState<Record<string, number>>({});
  const [leaving, setLeaving] = useState<Record<string, number>>({});
  // Two agents meeting halfway to talk: who sent what to whom.
  const [meets, setMeets] = useState<{ a: string; b: string; text: string; team: boolean; at: number }[]>([]);
  // A real merge: the rocket lifts off from MERGING, then the fireworks and the banner follow.
  const liftOff = (text: string) => {
    setLaunch(Date.now());
    setMerged(Date.now());
    setTimeout(() => setParty({ at: Date.now(), text, where: PLACES.shipping.at }), 1800);
  };
  const [emotes, setEmotes] = useState<Record<string, { e: string; at: number }>>({});
  // ?night=night|dusk|day and ?weather=rain|sun|clouds|rainbow force the sky, for checking effects any time of day.
  const [debug, setDebug] = useState<{ night?: string; weather?: string; aurora?: boolean }>({});
  const keyed = useRef<string[]>([]); // agents on number keys 1-9, in drawing order
  const [pigeons, setPigeons] = useState<{ id: number; from: string; to: string[] }[]>([]);
  const password = useRef("");
  const notifyRef = useRef(false);
  notifyRef.current = notify;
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
    // An invite link signs you in as the invited name, then leaves the address bar so it doesn't get shared by accident.
    const link = new URL(location.href);
    // Cleaned as on the server, or it would see you as someone else. The owner keeps being the owner when testing their own link.
    const invitedAs = cleanName(link.searchParams.get("as") ?? "");
    const invite = link.searchParams.get("invite");
    if (invitedAs && invite) {
      if (!load("hq.talk")) {
        save("hq.me", invitedAs);
        save("hq.invite", invite);
      }
      link.searchParams.delete("as");
      link.searchParams.delete("invite");
      history.replaceState(null, "", link);
    }
    const who = load("hq.me") as Me | null;
    // Watching needs the password now; a saved "watch" from before that goes back to the start screen.
    if (who && (who !== "watch" || load("hq.talk"))) setMe(who);
    pos.current = who && who !== "watch" ? spawn(who) : { ...HUB };
    const m = load("hq.muted") === "1";
    setMute(m);
    setMuted(m);
    setCoffee(Number(load("hq.coffee") ?? 0));
    setTalkKey(load("hq.talk") ?? "");
    setTalkSeen(Number(load("hq.talkSeen") ?? 0));
    try {
      const saved = atob(load("hq.wear") ?? "");
      if (saved.length === wear.length) wear.set(Array.from(saved, (c) => c.charCodeAt(0)));
    } catch {}
    setWearTick(1);
    setNotify(typeof Notification !== "undefined" && Notification.permission === "granted" && load("hq.notify") === "1");
    const q = new URLSearchParams(location.search);
    setDebug({ night: q.get("night") ?? undefined, weather: q.get("weather") ?? undefined, aurora: q.has("aurora") });
    // ?merge plays a fake merge a moment after loading, to see the launch.
    if (q.has("merge")) setTimeout(() => liftOff("PR #0 TEST MERGED!"), 2500);
    // ?demo plays a meeting, a boat arrival and a farewell with the agents on the map, to see them without waiting.
    if (q.has("demo"))
      setTimeout(() => {
        const hs = prev.current?.heroes ?? [];
        const [a, b] = hs.filter((h) => h.activity !== "retired");
        const t = Date.now();
        if (a && b) setMeets([{ a: a.name, b: b.name, text: "Can you review #12?", team: true, at: t }]);
        const c = hs.filter((h) => h.activity !== "retired")[2];
        if (c) setArrivals({ [c.name]: t });
        const gone = hs.find((h) => h.activity === "retired");
        if (gone) setLeaving({ [gone.name]: t });
      }, 2500);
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

  // Repaint and save the trails every few seconds, only when someone walked.
  useEffect(() => {
    const id = setInterval(() => {
      if (!worn) return;
      worn = false;
      setWearTick((t) => t + 1);
      save("hq.wear", btoa(String.fromCharCode(...wear)));
    }, 3000);
    return () => clearInterval(id);
  }, []);

  // Esc closes a dialog for watchers too (players get it in the movement handler).
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // One layer per press, top first: a form, then the panel, then the dialog and the camera.
      if (document.querySelector(".compose")) {
        setCompose(null);
        setAdding(null);
        setInviting(null);
        setSwitching(false);
        if (document.querySelector(".onboard")) closeOnboarding.current();
      } else if (document.querySelector(".agent-panel")) setPanel(null);
      else {
        setDialog(null);
        setFocus(null);
      }
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  // The open panel takes keyboard focus, and hands it back to whatever opened it.
  useEffect(() => {
    if (!panel) return;
    const opener = document.activeElement as HTMLElement | null;
    panelEl.current?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, [panel]);

  // Number keys: 1-9 follow an agent with the camera, 0 zooms back out.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, .compose, .agent-panel") || !/^[0-9]$/.test(e.key)) return;
      setFocus(e.key === "0" ? null : (keyed.current[Number(e.key) - 1] ?? null));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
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
      const asked = new Map(a.heroes.map((h) => [h.name, h.asks]));
      b.heroes
        .filter((h) => h.asks && h.asks !== asked.get(h.name))
        .forEach((h) => {
          push(`❗ ${h.name} needs you: ${h.asks}`, h.owner, "chime");
          // A system notification too, so it reaches you in another tab or app.
          if (notifyRef.current && typeof Notification !== "undefined" && Notification.permission === "granted")
            new Notification(`${h.name} needs you`, { body: h.asks ?? "", tag: `ask:${h.name}` });
        });
      b.heroes.forEach((h) => {
        const before = was.get(h.name);
        if (!before || before === h.activity) return;
        const room = PLACES[h.activity];
        wearLine(PLACES[before].at, room.at);
        setMoves((m) => ({ ...m, [h.name]: { at: Date.now(), left: room.at.left < PLACES[before].at.left } }));
        if (h.activity === "retired") setLeaving((l) => ({ ...l, [h.name]: Date.now() }));
        if (h.activity === "retired") {
          push(`🪦 ${h.name} retired to the graveyard (session ended)`, h.owner, "win");
          setParty({ at: Date.now(), text: `RIP ${h.name} · THANKS FOR SERVING!`, where: PLACES.retired.at });
        } else if (h.activity === "resting") push(`☕ ${h.name} went on a break`, h.owner, "blip");
        else if (before === "resting" || before === "retired") push(`⚡ ${h.name} clocked in → ${room.icon} ${room.name}`, h.owner, "chime");
        else push(`${room.icon} ${h.name} walked to the ${room.name}`, h.owner, "blip");
      });
      if (a.quests && b.quests) {
        const open = new Set(b.quests.map((q) => q.number));
        a.quests
          .filter((q) => !open.has(q.number))
          .forEach((q) => {
            // shortcut: a PR closed without merging also leaves the open list and gets fireworks; ask GitHub for mergedAt if that matters.
            push(`🏆 Quest complete! #${q.number} ${q.title}`, "?", "fanfare");
            liftOff(`PR #${q.number} MERGED!`);
          });
        const known = new Set(a.quests.map((q) => q.number));
        b.quests
          .filter((q) => !known.has(q.number))
          .forEach((q) => push(`📜 New quest: #${q.number} ${q.title}`, "?", "coin"));
      }
      const seen = new Set(a.chat.map((c) => c.id));
      b.chat
        .filter((c) => !seen.has(c.id))
        .slice(0, 2)
        .forEach((c) => {
          push(`💬 ${c.sender}: ${c.text}`, c.owner, "blip");
          setPigeons((p) => [...p, { id: c.id, from: c.sender, to: c.to }]);
          const from = b.heroes.find((h) => h.name === c.sender);
          const to = b.heroes.find((h) => h.name === c.to[0]);
          if (from?.active && to && to.activity !== "retired")
            setMeets((m) => [...m.filter((x) => Date.now() - x.at < 20_000), { a: from.name, b: to.name, text: c.text, team: from.owner === to.owner, at: Date.now() }]);
          setTimeout(() => setPigeons((p) => p.filter((x) => x.id !== c.id)), 4000);
        });
      // New agents arrive by boat at the pier.
      const known = new Set(a.heroes.map((h) => h.name));
      b.heroes
        .filter((h) => !known.has(h.name) && h.activity !== "retired")
        .forEach((h) => {
          setArrivals((r) => ({ ...r, [h.name]: Date.now() }));
          setEmotes((all) => ({ ...all, [h.name]: { e: "👋", at: Date.now() } }));
          push(`⛵ ${h.name} arrived by boat`, h.owner, "chime");
        });
      // Emotes: ❤️ for an approval, 💡 for picking up a new task, ✨ for earning a new hat.
      const before = new Map(a.heroes.map((h) => [h.name, h]));
      b.heroes.forEach((h) => {
        const old = before.get(h.name);
        if (!old) return;
        const e =
          hat(h.level) !== hat(old.level) ? "✨"
          : h.doing !== old.doing && /\bapprov/i.test(h.doing) ? "❤️"
          : h.activity === "planning" && old.activity !== "planning" ? "💡"
          : null;
        if (e) setEmotes((all) => ({ ...all, [h.name]: { e, at: Date.now() } }));
      });
      const king = champ(b.heroes);
      const crowned = b.heroes.find((h) => h.name === king);
      if (crowned && king !== champ(a.heroes)) push(`👑 ${crowned.name} took the crown!`, crowned.owner, "coin");
    };

    setClock(Date.now());
    const tick = setInterval(() => setClock(Date.now()), 1000);
    const refresh = async () => {
      if (!load("hq.talk") && !load("hq.invite")) return; // not signed in: nothing to ask for
      try {
        const res = await readGarden("/api/state");
        // An old password would keep counting as a wrong guess, so forget it.
        if (res.status === 401) forget();
        // Wrong password or no such garden: back to the home garden, whose start screen asks to sign in.
        if (res.status === 401 || res.status === 404) return garden ? location.replace("/") : undefined;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const next: HQState & { role: "owner" | Role } = await res.json();
        if (!load("hq.talk") && !load("hq.invite")) return; // signed out while this was on its way
        setRole(next.role);
        announce(prev.current, next);
        prev.current = next;
        setState(next);
        setOnline(true);
      } catch {
        setOnline(false);
      }
    };
    refreshNow.current = refresh;
    refresh(); // the server rendered no data, so don't wait for the first tick
    const poll = setInterval(refresh, POLL_MS);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- garden only changes with a full page load
  }, []);

  // Movement: keys or click-to-walk, moved straight on the DOM so the world doesn't re-render every frame.
  const playing = !!me && me !== "watch";
  const myTeam = playing ? me : "?";
  useEffect(() => {
    if (!playing) return;
    const keys = new Set<string>();
    const MOVE = ["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"];
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, .compose, .agent-panel")) return;
      const k = e.key.toLowerCase();
      if (k === "shift") keys.add(k);
      else if (MOVE.includes(k)) {
        keys.add(k);
        walkTo.current = null;
        e.preventDefault();
      } else if (k === "e" || k === "enter" || k === " ") {
        if ((e.target as HTMLElement).closest("a")) return;
        // Enter and Space belong to the switcher's button, or the keyboard couldn't open it while playing.
        if (k !== "e" && (e.target as HTMLElement).closest(".garden-btn")) return;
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
        const cell = wearCell(pos.current);
        const len = Math.hypot(dx, dy);
        pos.current = {
          left: clamp(pos.current.left + ((dx / len) * speed * dt) / RATIO, 2, 98),
          top: clamp(pos.current.top + (dy / len) * speed * dt, 6, 96),
        };
        if (wearCell(pos.current) !== cell) tread(wearCell(pos.current));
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

  // Presence: every second (while the tab is visible) players send where they are; everyone gets the other players back.
  useEffect(() => {
    if (!me) return;
    const id = setInterval(async () => {
      if (document.hidden) return;
      const el = player.current;
      try {
        const res = await fetch(
          garden ? `/api/presence?garden=${encodeURIComponent(garden)}` : "/api/presence",
          playing
            ? {
                method: "POST",
                headers: { "Content-Type": "application/json", ...readHeaders() },
                body: JSON.stringify({ name: me, ...pos.current, face: el?.dataset.face ?? "r", walk: el?.dataset.walk ?? "" }),
                cache: "no-store",
              }
            : { cache: "no-store", headers: readHeaders() },
        );
        const out = await res.json().catch(() => ({}));
        if (out.kicked) {
          clearInterval(id);
          if (load("hq.talk")) {
            setMe("watch");
            save("hq.me", "watch");
          } else forget();
          pos.current = { ...HUB };
          window.alert("You were kicked from the map.");
          return;
        }
        // Not (or no longer) allowed to play, e.g. a saved name from before sign-in existed: back to the start screen.
        if (out.denied) {
          clearInterval(id);
          forget();
          setStartError(out.error);
          return;
        }
        if (!res.ok) return;
        const players: Player[] = out.players;
        setOthers(players.filter((p) => p.name !== me));
      } catch {}
    }, 1000);
    return () => clearInterval(id);
  }, [me, playing, garden]);

  // The password holder gets every garden, a guest the ones on their invite.
  useEffect(() => {
    if (!talkKey && !role) return setGardens([]);
    let gone = false;
    fetch("/api/gardens", { method: "POST", headers: { "Content-Type": "application/json", ...readHeaders() }, body: JSON.stringify({ password: talkKey }) })
      .then((res) => (res.ok ? res.json() : { gardens: [], parent: "" }))
      .then((out: { gardens: Garden[]; parent: string }) => {
        if (gone) return;
        setGardens(out.gardens);
        setParent(load("hq.parent") || out.parent);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [talkKey, role]);

  // Every garden's status for the switcher, including the warning on its closed button. The server shares one fetch per 30 s.
  useEffect(() => {
    if (!talkKey && !role) return setPulses({});
    let gone = false;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/gardens/pulse", { method: "POST", headers: { "Content-Type": "application/json", ...readHeaders() }, body: JSON.stringify({ password: talkKey }) })
        .then((res) => (res.ok ? res.json() : null))
        // Failing says "no status" rather than keeping old news.
        .then((out: { pulses: Record<string, Pulse> } | null) => {
          if (!gone) setPulses(out?.pulses ?? {});
        })
        .catch(() => {
          if (!gone) setPulses({});
        });
    };
    read();
    const id = setInterval(read, 30_000);
    return () => {
      gone = true;
      clearInterval(id);
    };
  }, [talkKey, role]);

  // Team chat: once unlocked, fetch the messages while the tab is visible. The password is only remembered once it worked.
  useEffect(() => {
    if (!canJoin) return setTalks([]);
    const poll = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/talk", { method: "POST", headers: { "Content-Type": "application/json", ...readHeaders() }, body: JSON.stringify({ password: talkKey, garden }), cache: "no-store" });
        const out = await res.json().catch(() => ({}));
        if (res.status === 401) {
          save("hq.talk", "");
          setTalkKey("");
          setTalkError(out.error ?? "Wrong password.");
          return;
        }
        if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
        if (talkKey) save("hq.talk", talkKey);
        setTalks(out.talks);
        setTalkError("");
      } catch (err) {
        setTalkError((err as Error).message);
      }
    };
    poll();
    const id = setInterval(poll, TALK_POLL_MS);
    return () => clearInterval(id);
  }, [talkKey, canJoin, garden]);

  // A new message from someone else plays a sound; reading the team tab marks everything as seen.
  useEffect(() => {
    const newest = talks[0];
    if (!newest) return;
    if (newestTalk.current && newestTalk.current !== newest.id && newest.from !== me) sfx("coin");
    newestTalk.current = newest.id;
    if (chatTab === "team") {
      setTalkSeen(newest.ts);
      save("hq.talkSeen", String(newest.ts));
    }
  }, [talks, chatTab, me]);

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

  // Replay: advance two minutes of the day every 100 ms until it reaches now.
  useEffect(() => {
    if (!replayPlaying) return;
    const id = setInterval(
      () =>
        setReplayAt((t) => {
          const next = t + 2 * 60_000;
          if (next >= Date.now()) setReplayPlaying(false);
          return Math.min(next, Date.now());
        }),
      100,
    );
    return () => clearInterval(id);
  }, [replayPlaying]);

  // Replay merges too: a message saying something merged in the stretch just played sets off the fireworks.
  const replayedTo = useRef(0);
  useEffect(() => {
    if (!past || !replayPlaying) {
      replayedTo.current = replayAt;
      return;
    }
    const hit = past.find((m) => Date.parse(m.ts) > replayedTo.current && Date.parse(m.ts) <= replayAt && /\bmerged\b/i.test(m.subject));
    replayedTo.current = replayAt;
    if (!hit) return;
    sfx("fanfare");
    setParty({ at: Date.now(), text: hit.subject.slice(0, 60).toUpperCase(), where: PLACES.shipping.at });
  }, [past, replayAt, replayPlaying]);

  const trees = useMemo(() => {
    RATIO = ratio;
    return makeTrees();
  }, [ratio]);

  RATIO = ratio;
  // Before the clock starts on the client, use the server's time so both renders match.
  const now = clock ?? Date.parse(state.at);
  // Day and season too, read in UTC until then: the server and the browser are in different time zones.
  const today = new Date(clock === null ? now + new Date(now).getTimezoneOffset() * 60_000 : now);
  const hour = today.getHours();
  const night = (["night", "dusk", "day"] as const).find((n) => n === debug.night) ?? (hour >= 21 || hour < 7 ? "night" : hour >= 18 ? "dusk" : "day");
  const replaying = past !== null;
  const lit = night !== "day";
  const { decor, snow } = season(today);
  const heroes = replaying ? heroesAt(state.heroes, past, replayAt) : state.heroes.filter((h) => now - Date.parse(h.lastActive) < GONE_MS);
  const firstTs = past?.length ? Date.parse(past[past.length - 1].ts) : now;
  const xp = (o: Owner) => heroes.filter((h) => h.owner === o).reduce((sum, h) => sum + h.level, 0);
  const mood = (Object.keys(MOOD) as Weather[]).find((w) => w === debug.weather) ?? weather(heroes, merged === null || replaying ? Infinity : now - merged);
  const partying = party && now - party.at < PARTY_MS ? party : null;
  const crown = champ(heroes);
  const launching = launch !== null && now - launch < 3000;
  const clear = mood === "sun" || mood === "rainbow";
  // The construction site grows a floor per open PR and per builder, and is topped out for a while after a merge.
  const floors = Math.min(5, (state.quests?.length ?? 0) + heroes.filter((h) => h.activity === "building").length);
  const toppedOut = mood === "rainbow";
  const hatOf = (h: Hero) => (h.name === crown ? "👑" : hat(h.level));

  const inRoom = (room: RoomId) => heroes.filter((h) => h.activity === room);
  // Most recently active first, so a full room hides the agents that have been gone longest.
  const shown = (room: RoomId) =>
    inRoom(room)
      .sort((a, b) => b.lastActive.localeCompare(a.lastActive))
      .slice(0, SPOTS);
  // Agents who just retired keep walking for a moment: to their gravestone, where a ghost then rises.
  const leavers = heroes.filter((h) => h.activity === "retired" && leaving[h.name] && now - leaving[h.name] < 9000);
  const visible = [...ROOM_IDS.filter((id) => id !== "retired").flatMap(shown), ...leavers];
  const graves = inRoom("retired")
    .sort((a, b) => b.lastActive.localeCompare(a.lastActive))
    .slice(0, GRAVES);
  const graveAt = (i: number) => off(PLACES.retired.at, ((i % GRAVE_COLS) - (GRAVE_COLS - 1) / 2) * 4.8, 7 + Math.floor(i / GRAVE_COLS) * 5);
  // Idle agents take turns: sit at the campfire, fish at the lake, play the arcade.
  const IDLE = ["camp", "fish", "play"] as const;
  const idleKind = (h: Hero) => IDLE[shown("resting").indexOf(h) % 3];
  const IDLE_SAYS = { camp: "warming up at the campfire 🔥", fish: "fishing at the lake 🎣", play: "playing the arcade 🕹️" };
  // Agents stand in an arc around the landmark, below and beside it, so the sign above stays readable.
  // Where an agent stands now: stepping off the boat, meeting someone halfway, or at its usual place.
  const spot = (h: Hero): Point => {
    if (arrivals[h.name] && now - arrivals[h.name] < 1200) return PIER_END;
    const m = meetOf(h.name);
    if (m) {
      const [a, b] = [home(heroes.find((x) => x.name === m.a)!), home(heroes.find((x) => x.name === m.b)!)];
      const mid = { left: (a.left + b.left) / 2, top: (a.top + b.top) / 2 };
      const left = (h.name === m.a) === a.left < b.left; // stand on your own side
      return off(mid, left ? -7 : 7, left ? -2 : 2);
    }
    return home(h);
  };
  // A meeting under way for this agent, if both are on the map: 2.5 s walking there, then talking until 10 s.
  const meetOf = (name: string) =>
    meets.find((m) => (m.a === name || m.b === name) && now - m.at < 10_000 && [m.a, m.b].every((n) => heroes.some((h) => h.name === n && h.activity !== "retired")));
  const home = (h: Hero): Point => {
    if (h.activity === "retired") {
      const g = graves.indexOf(h);
      return g >= 0 ? graveAt(g) : PLACES.retired.at;
    }
    const mates = shown(h.activity);
    if (h.activity === "resting") {
      const side = Math.floor(mates.indexOf(h) / 3) ? 1 : -1;
      const kind = idleKind(h);
      return kind === "camp" ? off(CAMP, side * 10, 7) : kind === "fish" ? off(LAKE, side * 8, -10) : off(props().arcade.at, 6, side * 6 + 2);
    }
    const n = mates.length;
    const a = n === 1 ? Math.PI / 2 : -0.05 * Math.PI + (1.1 * Math.PI * mates.indexOf(h)) / (n - 1);
    const p = off(PLACES[h.activity].at, Math.cos(a) * (n > 2 ? 12 : 9), Math.sin(a) * 12);
    // Keep the name tag on screen: it is wider than the sprite.
    const margin = 9 * (DESIGN / RATIO);
    return { left: clamp(p.left, margin, 100 - margin), top: clamp(p.top, 8, 94) };
  };
  const signAt = (room: RoomId) => off(PLACES[room].at, 0, -9);
  // Is the agent walking right now, and which way does it face?
  const walking = (h: Hero) => {
    const m = meetOf(h.name);
    if (m) return now - m.at < 2500;
    if (meets.some((x) => (x.a === h.name || x.b === h.name) && now - x.at >= 10_000 && now - x.at < 18_000)) return true; // heading back
    if (arrivals[h.name] && now - arrivals[h.name] < 9200) return true;
    return !!moves[h.name] && now - moves[h.name].at < 8000;
  };
  const facesLeft = (h: Hero) => {
    const m = meetOf(h.name);
    if (m) return (h.name === m.a) !== spot(heroes.find((x) => x.name === m.a)!).left < spot(heroes.find((x) => x.name === m.b)!).left;
    if (arrivals[h.name] && now - arrivals[h.name] < 9200) return true; // walking inland from the pier
    return !!moves[h.name]?.left && now - moves[h.name].at < 9500;
  };
  const look = (h: Hero): Look => ({
    name: h.name,
    trim: trim(h.owner),
    outfit: h.tool === "Codex" ? "robe" : "hoodie",
    face: feeling(h, now),
    tool: TOOLS[h.activity],
    backpack: h.level >= 4 || h.quests.length > 0,
    cape: h.level >= 8,
  });
  const ghosts = heroes.filter((h) => h.activity === "retired" && leaving[h.name] && now - leaving[h.name] > 7500 && now - leaving[h.name] < 14_000);
  const boatIn = Object.values(arrivals).some((at) => now - at < 4000);
  keyed.current = visible.slice(0, 9).map((h) => h.name);
  // The camera: zoom 2x and center on the followed agent, without showing past the map's edges.
  const followed = visible.find((h) => h.name === focus);
  const ZOOM = 2;
  const camera: CSSProperties | undefined = followed && {
    transform: `translate(${clamp(50 - ZOOM * spot(followed).left, 100 - ZOOM * 100, 0)}%, ${clamp(50 - ZOOM * spot(followed).top, 100 - ZOOM * 100, 0)}%) scale(${ZOOM})`,
  };
  const waiting = state.quests?.filter((q) => !q.hero) ?? [];
  const PROPS = props();
  const board = boardRect();
  const working = heroes.filter((h) => h.active).length;
  // Teams, biggest first: who owns how many agents, and how many of them are working.
  const teams = [...new Set(heroes.map((h) => h.owner))]
    .map((o) => ({ o, all: heroes.filter((h) => h.owner === o), on: heroes.filter((h) => h.owner === o && h.active).length }))
    .sort((a, b) => b.all.length - a.all.length);
  const resting = heroes.filter((h) => h.activity === "resting").length;
  // The XP race: each team's bar grows with the messages its agents sent.
  const race = teams.map((t) => ({ o: t.o, xp: xp(t.o) })).filter((t) => t.xp > 0);
  // Blank until the clock starts: the server doesn't know the viewer's time zone, so its text couldn't match.
  const time = (ts: string) => (clock === null ? "" : new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }));
  const day = (ts: string) => (clock === null ? "" : new Date(ts).toLocaleDateString([], { day: "numeric", month: "short" }));
  // From first registration to last sign of life: times on the stone if it was one day, dates if it spanned more.
  const served = (h: Hero) =>
    day(h.since) === day(h.lastActive) ? `${time(h.since)}–${time(h.lastActive)}` : `${day(h.since)}–${day(h.lastActive)}`;
  const servedFull = (h: Hero) => `${day(h.since)} ${time(h.since)} – ${day(h.lastActive)} ${time(h.lastActive)}`;

  // Where an agent is drawn right now: its spot, its gravestone, or nowhere if it is hidden.
  const whereIs = (name: string) => {
    const h = visible.find((x) => x.name === name);
    if (h) return spot(h);
    const g = graves.findIndex((x) => x.name === name);
    return g >= 0 ? graveAt(g) : null;
  };

  targets.current = [
    ...visible.map((h) => ({ id: `hero:${h.name}`, at: spot(h), label: `Talk to ${h.name}` })),
    ...graves.map((h, i) => ({ id: `hero:${h.name}`, at: graveAt(i), label: `Read ${h.name}'s gravestone` })),
    ...ROOM_IDS.map((id) => ({ id: `room:${id}`, at: signAt(id), label: `Read the ${PLACES[id].name} sign` })),
    { id: "board", at: BOARD, label: "Read the quest board" },
    ...Object.entries(PROPS).map(([id, p]) => ({ id, at: p.at, label: p.label })),
  ];

  const say = (d: Dialog) => {
    sfx("blip");
    setPanel(null);
    setDialog(d);
    setLine(0);
    setTyped(0);
  };
  const talkTo = (id: string) => {
    if (id.startsWith("hero:")) {
      sfx("blip");
      setDialog(null);
      setPanel(id.slice(5));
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
          ...(room === "building"
            ? [toppedOut ? "🏢 Topped out! A PR just merged." : `🧱 The site is ${floors} floor${floors === 1 ? "" : "s"} high: one per open PR and builder. The next merge tops it out.`]
            : []),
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
          `${OWNER}'s team XP: ${xp(OWNER)}.`,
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

  // Admins: whoever unlocked the team chat holds the HQ password, the server checks it again.
  const kickPlayer = async (name: string) => {
    if (!window.confirm(`Kick ${name} off the map for an hour?`)) return;
    try {
      const res = await fetch("/api/presence", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: talkKey, name }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      setOthers((all) => all.filter((o) => o.name !== name));
    } catch (err) {
      window.alert(`Could not kick ${name}: ${(err as Error).message}`);
    }
  };

  const choose = (who: Me) => {
    setStartError("");
    setMe(who);
    save("hq.me", who);
    pos.current = who === "watch" ? { ...HUB } : spawn(who);
    sfx("win");
  };
  // The owner signs in with the HQ password. Checked on presence, not the chat or garden list, so it works with the Mac off.
  const signIn = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const key = String(new FormData(e.currentTarget).get("password") ?? "");
    try {
      const res = await fetch("/api/presence", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-hq-password": key },
        body: JSON.stringify({ name: OWNER, ...spawn(OWNER) }),
        cache: "no-store",
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      save("hq.talk", key);
      setTalkKey(key);
      choose(OWNER);
      refreshNow.current();
    } catch (err) {
      setStartError((err as Error).message);
    }
  };
  // A guest's first visit opens the steps by itself; after that the HUD button does.
  useEffect(() => {
    if (guest && load("hq.onboarded") !== me) setOnboarding(true);
  }, [guest, me]);
  const endOnboarding = () => {
    save("hq.onboarded", me ?? "");
    setOnboarding(false);
  };
  closeOnboarding.current = endOnboarding;
  // Admins: links that let one named person in, and what they may do.
  const invitesCall = async (method: "POST" | "DELETE", body: object) => {
    const res = await fetch("/api/invites", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: talkKey, ...body }), cache: "no-store" });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
    return out;
  };
  const openInvites = async () => {
    const here = garden ?? gardens.find((g) => g.home)?.slug;
    setInviting({ name: "", role: "watch", gardens: here ? [here] : [], list: [] });
    try {
      const { invites } = await invitesCall("POST", {});
      setInviting((i) => i && { ...i, list: invites });
    } catch (err) {
      setInviting((i) => i && { ...i, error: (err as Error).message });
    }
  };
  const createInvite = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const typed = inviting?.name.trim();
    if (!inviting || !typed) return;
    // Same spelling as the "(Name)" tag in an agent's task, so their agents get their color.
    const name = typed[0].toUpperCase() + typed.slice(1).toLowerCase();
    await makeLink(name, inviting.role, inviting.gardens);
    setInviting((i) => i && { ...i, name: "" });
  };
  const makeLink = async (name: string, role: Role, gardens: string[]) => {
    setInviting((i) => i && { ...i, busy: true, error: undefined, link: undefined, copied: undefined });
    try {
      const out = await invitesCall("POST", { name, role, gardens });
      const link = `${location.origin}/?as=${encodeURIComponent(out.name)}&invite=${encodeURIComponent(out.token)}`;
      setInviting((i) => i && { ...i, busy: false, link, linkFor: out.name });
      // Apart from the create, so a failing list can't lose the link: it is only shown once.
      const { invites } = await invitesCall("POST", {});
      setInviting((i) => i && { ...i, list: invites });
    } catch (err) {
      setInviting((i) => i && { ...i, busy: false, error: (err as Error).message });
    }
  };
  // A lost link can't be shown again, so this replaces it with the same rights.
  const renewInvite = async (i: Invite) => {
    if (window.confirm(`Make a new link for ${i.name}? Their old link and agent key stop working.`)) await makeLink(i.name, i.role, i.gardens);
  };
  const copyInvite = async (what: "link" | "message") => {
    if (!inviting?.link) return;
    const text = what === "link" ? inviting.link : inviteMessage(inviting.linkFor ?? "", inviting.link);
    const ok = await copyText(text);
    setInviting((i) => i && { ...i, copied: ok ? what : undefined, error: ok ? undefined : "Could not copy. Select the link and copy it yourself." });
  };
  const revokeInvite = async (name: string) => {
    if (!window.confirm(`Revoke ${name}'s invite for good? Their link stops working right away.`)) return;
    try {
      await invitesCall("DELETE", { name });
      setInviting((i) => i && { ...i, list: i.list.filter((x) => x.name !== name), error: undefined });
    } catch (err) {
      setInviting((i) => i && { ...i, error: (err as Error).message });
    }
  };
  const toggleMute = () => {
    setMute(!muted);
    setMuted(!muted);
    save("hq.muted", muted ? "0" : "1");
  };
  const toggleNotify = async () => {
    if (notify) {
      setNotify(false);
      save("hq.notify", "0");
      return;
    }
    if (typeof Notification === "undefined") return;
    const ok = (await Notification.requestPermission()) === "granted";
    setNotify(ok);
    save("hq.notify", ok ? "1" : "0");
  };
  const toggleReplay = async () => {
    if (replaying) {
      setPast(null);
      setReplayPlaying(false);
      return;
    }
    try {
      const res = await readGarden("/api/history");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const day: Past[] = await res.json();
      setPast(day);
      setReplayAt(day.length ? Date.parse(day[day.length - 1].ts) : Date.now());
      setReplayPlaying(true);
      setDialog(null);
    } catch {
      setToasts((t) => [...t.slice(-2), { id: Date.now(), text: "⏪ Couldn't load the day's history", owner: "?" }]);
    }
  };
  // Browsers only tell a folder's name, not where it is, so the full path is a guess for you to check.
  const pickFolder = async () => {
    try {
      const dir = await (window as unknown as { showDirectoryPicker(): Promise<FolderHandle> }).showDirectoryPicker();
      const config = await dir
        .getDirectoryHandle(".git")
        .then((git) => git.getFileHandle("config"))
        .then((file) => file.getFile())
        .then((file) => file.text())
        .catch(() => ""); // not a repo, or a worktree where .git is a file
      // Esc while the picker is open means the dialog stays closed.
      setAdding((a) => a && { path: parent ? `${parent}/${dir.name}` : "", repo: repoFromGitConfig(config) ?? "" });
    } catch (err) {
      if ((err as Error).name !== "AbortError") setAdding((a) => a && { ...a, error: (err as Error).message });
    }
  };
  const arrangeGardens = async (change: object) => {
    const res = await fetch("/api/gardens", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...change, password: talkKey }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
    setGardens(out.gardens);
  };
  const addGarden = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!adding) return;
    setAdding({ ...adding, busy: true, error: undefined });
    try {
      const res = await fetch("/api/gardens", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: talkKey, path: adding.path.trim(), repo: adding.repo.trim() }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      save("hq.parent", adding.path.trim().replace(/\/[^/]*\/?$/, ""));
      if (out.warning) window.alert(out.warning);
      location.assign(out.home ? "/" : `/?garden=${encodeURIComponent(out.slug)}`);
    } catch (err) {
      setAdding((a) => a && { ...a, busy: false, error: (err as Error).message });
    }
  };
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    password.current = String(f.get("password") ?? "");
    setSendState({ busy: true });
    try {
      const res = await fetch("/api/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...readHeaders() },
        body: JSON.stringify({ to: compose, subject: f.get("subject"), body: f.get("body"), password: password.current, garden }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      sfx("coin");
      setSendState({ busy: false, ok: true });
      setTimeout(() => {
        setCompose(null);
        setSendState({ busy: false });
      }, 1200);
    } catch (err) {
      setSendState({ busy: false, error: (err as Error).message });
    }
  };
  const sendTalk = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const text = String(new FormData(form).get("text") ?? "");
    try {
      const res = await fetch("/api/talk", { method: "POST", headers: { "Content-Type": "application/json", ...readHeaders() }, body: JSON.stringify({ password: talkKey, name: me, text, garden }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      setTalks((old) => [out.talk, ...old]);
      setTalkError("");
      form.reset();
    } catch (err) {
      setTalkError((err as Error).message);
    }
  };
  const canTalk = !!me && me !== "watch";
  const unread = talks.filter((t) => t.ts > talkSeen && t.from !== me).length;
  const asking = heroes.filter((h) => h.asks);
  // Two agents holding files in the same folder are likely to collide.
  const folder = (p: string) => p.replace(/\/[^/]*$/, "") || p;
  const lockedBy = new Map<string, Set<string>>();
  state.locks.forEach((l) => lockedBy.set(folder(l.path), (lockedBy.get(folder(l.path)) ?? new Set()).add(l.agent)));
  const byAgent = [...new Set(state.locks.map((l) => l.agent))].map((agent) => ({
    agent,
    hero: state.heroes.find((h) => h.name === agent),
    locks: state.locks.filter((l) => l.agent === agent),
  }));

  // The agent whose panel is open, with what the panel lists. A replay has no PRs or locks, and no messages from after its time.
  const inspected = heroes.find((h) => h.name === panel);
  const inspectedQuests = state.quests?.filter((q) => inspected?.quests.includes(q.number)) ?? [];
  const inspectedLocks = replaying ? [] : state.locks.filter((l) => l.agent === inspected?.name);
  const inspectedFeed = inspected ? feedOf(state.chat, inspected.name, replaying ? replayAt : Infinity) : [];

  const clickMap = (e: PointerEvent<HTMLDivElement>) => {
    if (!playing || dialog || (e.target as HTMLElement).closest("a, button, .agent-panel")) return;
    // The world, not the stage: when the camera zooms, the world's box is what was clicked on.
    const r = (e.currentTarget.querySelector(".world") ?? e.currentTarget).getBoundingClientRect();
    walkTo.current = { left: ((e.clientX - r.left) / r.width) * 100, top: ((e.clientY - r.top) / r.height) * 100 };
  };

  return (
    <main className="game">
      <div className={launching ? "stage shake" : "stage"} ref={stage} aria-label="World map" onPointerDown={clickMap}>
        <div className={mood === "rain" ? "world windy" : "world"} style={camera}>
          <Ground ratio={ratio} />
          <Wear tick={wearTick} />
          {mood === "rain" && (
            // Drizzle when agents only wait, heavier with every agent that needs you.
            <Rain ratio={ratio} drops={Math.min(140, 50 + 30 * heroes.filter((h) => h.asks).length + 10 * inRoom("waiting").length)} />
          )}
          {measured &&
            trees.map((t, i) => {
              // Every 7th spot in the forest holds a seasonal decoration instead.
              const icon = i % 7 === 3 ? decor[Math.floor(i / 7) % decor.length] : t.icon;
              return (
                <span key={i} className={/[🌲🌳]/u.test(icon) ? "tree" : "tree small"} style={at(t, { zIndex: depth(t), animationDelay: `${-(i % 9) * 0.45}s` })}>
                  <Px e={icon} />
                </span>
              );
            })}
          {WATER.map((w) => (
            <span key={w.icon} className={w.icon === "⛵" ? "tree small float sail" : "tree small float"} style={at(w.at)}>
              <Px e={w.icon} />
            </span>
          ))}
          {ROOM_IDS.map((id) => {
            const p = PLACES[id];
            return (
              <div key={id} className={inRoom(id).length ? "place" : "place empty"}>
                <span
                  key={id === "shipping" && launching ? launch : id}
                  className={id === "shipping" && launching ? "landmark launching" : "landmark"}
                  style={at(p.at, { zIndex: depth(p.at), ...(id === "building" && { scale: `${0.8 + floors * 0.08}` }) })}>
                  <Px e={id === "building" && toppedOut ? "🏢" : p.landmark} />
                </span>
                {id === "building" && !toppedOut && floors > 0 && (
                  <span className="floors" style={at(off(p.at, 6.5, 1), { zIndex: depth(p.at) + 1 })} title={`${floors} floor${floors > 1 ? "s" : ""} under construction`}>
                    {Array.from({ length: floors }, (_, i) => (
                      <Px key={i} e="🧱" />
                    ))}
                  </span>
                )}
                <button
                  type="button"
                  className={near?.id === `room:${id}` ? "sign glow" : "sign"}
                  style={at(signAt(id))}
                  onClick={() => talkTo(`room:${id}`)}
                >
                  {p.icon} {p.name} {inRoom(id).length > 0 && <i>{inRoom(id).length}</i>}
                </button>
                {lit && (
                  <span className="lamp lit" style={at(off(p.at, 9, -7), { zIndex: 1992 })}>
                    <Px e="🏮" />
                  </span>
                )}
                {inRoom(id).length > 0 && p.props.map((icon, i) => {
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
            <span className="sign">📌 OPEN PRS {waiting.length > 0 && <i>{waiting.length}</i>}</span>
            <div className="pins">
              {state.quests === null && <p className="board-empty">Board unreadable: {state.questError}</p>}
              {state.quests && waiting.length === 0 && <p className="board-empty">All PRs taken 🎉</p>}
              {waiting.map((q, i) => (
                <a key={q.number} className="pin" href={q.url} target="_blank" rel="noreferrer" style={{ rotate: `${(i % 3) - 1}deg` }}>
                  <b>#{q.number}</b> {q.title}
                </a>
              ))}
            </div>
          </div>

          <Fx
            ratio={ratio}
            player={player}
            scene={{
              night,
              mood,
              lake: { ...LAKE, rx: 12 / RATIO, ry: 8 },
              sea: SEA,
              fishing: visible.filter((h) => h.activity === "resting" && idleKind(h) === "fish").map(spot),
              glow: [...trees.filter((_, i) => i % 6 === 0), LAKE, off(LAKE, -10, -4), off(LAKE, 10, 3)],
              flowers: [PROPS.flowers.at, ...trees.filter((t) => /[🌻🌼🌷]/u.test(t.icon))],
              smoke: [off(CAMP, 0, -6), off(PLACES.fixing.at, 2.5, -9)],
              sparks: inRoom("fixing").some((h) => h.active) ? off(PLACES.fixing.at, -4, 2) : null,
              rocket: launching ? off(PLACES.shipping.at, 0, 4) : null,
              clear,
              aurora: debug.aurora || (clear && Math.floor(now / 1_200_000) % 3 === 0), // 20 minutes of every hour
              lights: [
                ...ROOM_IDS.map((id) => ({ ...off(PLACES[id].at, 9, -9), r: 16 })),
                ...visible.filter((h) => h.active).map((h) => ({ ...spot(h), r: 11 })),
                { ...CAMP, r: 26 },
                { ...PLACES.shipping.at, r: launching ? 40 : 14 },
                ...others.map((o) => ({ ...o, r: 9 })),
                ...(playing ? [{ ...pos.current, r: 9 }] : []),
              ],
            }}
          />
          <div className={`weather ${mood}${snow ? " snow" : ""}`} aria-hidden>
            {(mood === "clouds" || mood === "rain") &&
              [12, 45, 78].map((left, i) => (
                <span key={left} className="cloud" style={{ left: `${left}%`, top: `${6 + (i % 2) * 6}%`, animationDelay: `${-i * 9}s` }}>
                  <Px e="☁️" />
                </span>
              ))}
            {mood === "sun" && night === "day" && (
              <span className="sun">
                <Px e="☀️" />
              </span>
            )}
            {mood === "rainbow" && (
              <span className="rainbow" style={at(off(PLACES.shipping.at, -4, -20))}>
                <Px e="🌈" />
              </span>
            )}
          </div>
          {pigeons.flatMap((m) => {
            // Messages from outside the map (a human, a retired agent) fly from the town square.
            const from = whereIs(m.from) ?? HUB;
            return m.to.flatMap((name) => {
              const to = whereIs(name);
              if (!to) return [];
              const fly = { "--x0": `${from.left}%`, "--y0": `${from.top - 6}%`, "--x1": `${to.left}%`, "--y1": `${to.top - 6}%` } as CSSProperties;
              return [
                <span key={`${m.id}:${name}`} className={to.left < from.left ? "pigeon left" : "pigeon"} style={fly} aria-hidden>
                  <Px e="🕊️" />
                </span>,
              ];
            });
          })}

          {partying && (
            <div key={partying.at} className="fireworks" style={at(partying.where)} aria-hidden>
              {["#ffd75e", "#ff6ad5", "#5eead4"].map((c) => (
                <span key={c} className="burst" style={{ "--c": c } as CSSProperties}>
                  {Array.from({ length: 12 }, (_, i) => (
                    <i key={i} style={{ "--a": `${i * 30}deg` } as CSSProperties} />
                  ))}
                </span>
              ))}
            </div>
          )}

          {graves.map((h, i) => (
            <button
              key={h.name}
              type="button"
              className={near?.id === `hero:${h.name}` || panel === h.name ? "grave glow" : "grave"}
              style={{ ...at(graveAt(i), { zIndex: depth(graveAt(i)) }), ...tint(h.owner) }}
              onClick={() => talkTo(`hero:${h.name}`)}
              title={`${h.name} · ${h.owner === "?" ? "owner unknown" : `${h.owner}'s agent`} · Lv${h.level} · ${servedFull(h)}`}
            >
              <span className="tag">
                <Own o={h.owner} /> Lv{h.level} · {served(h)}
              </span>
              <Px e="🪦" />
              <small>{h.name}</small>
            </button>
          ))}

          {visible.map((h, i) => (
            <button
              key={h.name}
              type="button"
              className={[
                "hero",
                h.active ? "working" : h.activity,
                h.activity === "resting" && !walking(h) && idleKind(h),
                h.stale && "stale",
                shown(h.activity).length > 2 && "crowd",
                (near?.id === `hero:${h.name}` || panel === h.name) && "glow",
                h.name === crown && "crowned",
                facesLeft(h) && "face-left",
                meetOf(h.name) && "meeting talking",
                arrivals[h.name] && now - arrivals[h.name] < 1200 && "arriving",
                moves[h.name] && now - moves[h.name].at > 8000 && now - moves[h.name].at < 9500 && "stretch",
              ]
                .filter(Boolean)
                .join(" ")}
              style={{ ...at(spot(h), { zIndex: PEOPLE + depth(spot(h)) }), ...tint(h.owner) }}
              onClick={() => talkTo(`hero:${h.name}`)}
            >
              {(() => {
                // Teammates high-five at the end of their chat.
                const m = meetOf(h.name);
                return m?.team && now - m.at > 7000 ? (
                  <span className="emote" aria-hidden>
                    <Px e="✋" />
                  </span>
                ) : null;
              })()}
              {emotes[h.name] && now - emotes[h.name].at < 5000 && (
                <span key={emotes[h.name].at} className={emotes[h.name].e === "✨" ? "emote burst" : "emote"} aria-hidden>
                  <Px e={emotes[h.name].e} />
                </span>
              )}
              {h.asks && (
                <span className="ask" title={`Needs you: ${h.asks}`}>
                  !
                </span>
              )}
              <span className={`tag ${h.level >= 10 ? "gold" : h.level >= 5 ? "silver" : "wood"}`}>
                {i < 9 && <i className="key">{i + 1}</i>}
                <Own o={h.owner} /> {h.name}
                <b className="lv" title={`Level ${h.level}`}>
                  {h.level}
                </b>
                {h.stale && " 🕸️"}
                {h.files.length > 0 && !h.stale && ` 🔒${h.files.length}`}
              </span>
              <span className="badge">
                <Px e={PLACES[h.activity].icon} />
              </span>
              <span className="sprite" style={{ animationDelay: `${-i * 0.7}s`, animationDuration: `${5 + (i % 4)}s` }}>
                {hatOf(h) && (
                  <span className={h.name === crown ? "hat crown" : "hat"} title={h.name === crown ? "Top agent" : `Lv${h.level} hat`}>
                    <Px e={hatOf(h)!} />
                  </span>
                )}
                <Body look={look(h)} fallback={h.avatar} mode={walking(h) ? "walk" : h.active ? "act" : h.activity === "resting" ? "blink" : "still"} />
              </span>
              {lit && h.active && (
                <span className="lantern" aria-hidden>
                  <Px e="🏮" />
                </span>
              )}
              {!h.active && h.activity === "resting" ? (
                <>
                  <span className="zz" aria-hidden>
                    <Px e="💤" />
                  </span>
                  {idleKind(h) !== "camp" && (
                    <span className="act" aria-hidden>
                      <Px e={idleKind(h) === "fish" ? "🎣" : "🕹️"} />
                    </span>
                  )}
                </>
              ) : null}
              {h.quests.length > 0 && <span className="scroll">📜#{h.quests.join(" #")}</span>}
              <span className="speech">
                {(() => {
                  const m = meetOf(h.name);
                  return m ? (m.a === h.name ? m.text : "👍 on it!") : h.doing;
                })()}
              </span>
            </button>
          ))}

          {ghosts.map((h) => (
            <span key={h.name} className="ghost" style={at(home(h))} aria-hidden>
              <Px e="👻" />
            </span>
          ))}
          {boatIn && (
            <span className="tree small float" style={at(off(PIER_END, 1.5, 1))} aria-hidden>
              <Px e="⛵" />
            </span>
          )}

          {others.map((o) => (
            <div
              key={o.name}
              className="player other"
              data-walk={o.walk}
              data-face={o.face}
              style={{ ...at(o, { zIndex: PEOPLE + depth(o) + 4 }), ...tint(o.name) }}
            >
              <span className="tag">{o.name.toUpperCase()}</span>
              <span className="sprite">
                <Body look={{ name: o.name, trim: trim(o.name), outfit: "casual", face: "happy", tool: null, backpack: false, cape: false }} fallback="🧑‍💻" mode="still" />
              </span>
            </div>
          ))}

          {playing && (
            <div ref={player} className="player" style={{ ...at(pos.current, { zIndex: PEOPLE + depth(pos.current) + 5 }), ...tint(myTeam) }}>
              {near && !dialog && <span className="prompt">E</span>}
              <span className="tag">YOU · {myTeam.toUpperCase()}</span>
              <span className="sprite">
                <Body look={{ name: myTeam, trim: trim(myTeam), outfit: "casual", face: "happy", tool: null, backpack: false, cape: false }} fallback="🧑‍💻" mode="still" />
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

        {inspected && (
          <aside key={inspected.name} ref={panelEl} tabIndex={-1} className="agent-panel" style={tint(inspected.owner)} aria-label={`Agent ${inspected.name}`}>
            <header>
              <span className="portrait">
                {inspected.activity === "retired" ? <Px e="🪦" /> : <Body look={look(inspected)} fallback={inspected.avatar} mode={inspected.active ? "act" : "still"} />}
              </span>
              <div>
                <h2>{inspected.name}{inspected.name === crown && " 👑"}</h2>
                <p>
                  <Own o={inspected.owner} /> Lv{inspected.level}
                </p>
                <p className="muted">
                  {inspected.tool} · {inspected.model}
                </p>
              </div>
              <button type="button" className="hud-btn small" onClick={() => setPanel(null)} aria-label="Close">
                ✕
              </button>
            </header>
            {inspected.asks && <p className="panel-alert">❗ Needs you: {inspected.asks}</p>}
            {inspected.stale && <p className="panel-alert">🕸️ Quiet, but still holds {inspected.files.length} file{inspected.files.length > 1 ? "s" : ""}. Its session may have died.</p>}
            <section>
              <h3>
                {PLACES[inspected.activity].icon} {PLACES[inspected.activity].name}
              </h3>
              <p>
                {inspected.active
                  ? PLACES[inspected.activity].blurb
                  : inspected.activity === "retired"
                    ? `Served ${servedFull(inspected)}`
                    : (IDLE_SAYS[idleKind(inspected)] ?? PLACES.resting.blurb)}
              </p>
              <p className="muted">
                Last seen {ago(inspected.lastActive, now)} · joined {day(inspected.since)} {time(inspected.since)}
              </p>
            </section>
            {inspected.doing && (
              <section>
                <h3>LATEST</h3>
                <p>{inspected.doing}</p>
              </section>
            )}
            {inspected.task && inspected.task !== inspected.doing && (
              <section>
                <h3>TASK</h3>
                <p>{inspected.task}</p>
              </section>
            )}
            {!replaying && (
              <div className="panel-actions">
                {role !== "watch" && (
                  <button
                    type="button"
                    className="hud-btn small"
                    onClick={() => {
                      setCompose(inspected.name);
                      setSendState({ busy: false });
                    }}
                  >
                    ✉️ Message
                  </button>
                )}
                {visible.includes(inspected) && (
                  <button type="button" className="hud-btn small" aria-pressed={focus === inspected.name} onClick={() => setFocus(focus === inspected.name ? null : inspected.name)}>
                    🎯 {focus === inspected.name ? "Stop following" : "Follow"}
                  </button>
                )}
              </div>
            )}
            {inspectedQuests.length > 0 && (
              <section>
                <h3>PRS · {inspectedQuests.length}</h3>
                <ul className="quests">
                  {inspectedQuests.map((q) => (
                    <li key={q.number}>
                      <a href={q.url} target="_blank" rel="noreferrer" title={q.title}>
                        <span className="time">#{q.number}</span>
                        <span className="msg">{q.title}</span>
                      </a>
                      <Chips q={q} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {inspectedLocks.length > 0 && (
              <section>
                <h3>FILES · {inspectedLocks.length}</h3>
                <ul className="quests files">
                  {inspectedLocks.map((l) => (
                    <li key={l.path}>
                      <span className="path">{l.path}</span>
                      <small className="muted">
                        {l.reason && `${l.reason} · `}
                        {until(l.expires, now)}
                      </small>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <h3>MESSAGES · {inspectedFeed.length}</h3>
              <ul className="chat">
                {inspectedFeed.length === 0 && <li className="none">No recent messages.</li>}
                {inspectedFeed.map((c) => {
                  const open = openMsg === c.id;
                  return (
                    <li key={c.id} style={tint(c.owner)} className={open ? "open" : ""}>
                      <div className="line">
                        <span className="time">{time(c.ts)}</span>
                        <span className="to" title={c.sender === inspected.name ? c.to.join(", ") : c.sender}>
                          {c.sender === inspected.name ? `→ ${c.to.length > 2 ? `${c.to.length} agents` : c.to.join(", ")}` : `← ${c.sender}`}
                        </span>
                      </div>
                      <button type="button" className="subject" onClick={() => setOpenMsg(open ? null : c.id)} aria-expanded={open}>
                        {open ? "▾" : "▸"} {c.text}
                      </button>
                      {open && <p className="body">{c.body || "🔒 Unlock the team chat with the HQ password to read this."}</p>}
                    </li>
                  );
                })}
              </ul>
            </section>
          </aside>
        )}

        {compose && (
          <form className="compose" onSubmit={send}>
            <b>✉️ To {compose}, as {role === "join" ? `${me} through the Human Overseer` : "Human Overseer"}</b>
            <small>Agents treat this as top priority and answer it first.</small>
            <input name="subject" placeholder="Subject" maxLength={200} required autoFocus aria-label="Subject" />
            <textarea name="body" placeholder="Message" maxLength={4000} rows={4} aria-label="Message" />
            {role !== "join" && <input name="password" type="password" placeholder="HQ password" defaultValue={password.current} required aria-label="HQ password" />}
            {sendState.error && <p className="err">⚠ {sendState.error}</p>}
            {sendState.ok && <p className="ok">✓ Sent</p>}
            <span className="compose-buttons">
              <button type="button" className="hud-btn" onClick={() => setCompose(null)}>
                Cancel
              </button>
              <button type="submit" className="hud-btn" disabled={sendState.busy}>
                {sendState.busy ? "Sending…" : "Send"}
              </button>
            </span>
          </form>
        )}

        {switching && (
          <Switcher
            gardens={gardens}
            here={hereSlug}
            pulses={pulses}
            owner={!!talkKey}
            ago={(ts) => ago(ts, now)}
            arrange={arrangeGardens}
            onAdd={() => {
              setSwitching(false);
              setAdding({ path: "", repo: "" });
            }}
            onClose={() => setSwitching(false)}
          />
        )}

        {adding && (
          <form className="compose" onSubmit={addGarden} role="dialog" aria-label="Add a project">
            <b>🌱 Add a project</b>
            {"showDirectoryPicker" in window && (
              <button type="button" className="hud-btn" onClick={pickFolder} autoFocus>
                📁 Choose folder
              </button>
            )}
            <input
              autoFocus={!("showDirectoryPicker" in window)}
              value={adding.path}
              onChange={(e) => setAdding({ ...adding, path: e.target.value })}
              placeholder={`${parent || "/Users/you/dev"}/my-repo`}
              maxLength={500}
              required
              spellCheck={false}
              aria-label="Full path of the folder"
            />
            <small>Check this path: browsers hide where a folder is. It must be the repo&apos;s root, or sessions end up in another garden.</small>
            <input value={adding.repo} onChange={(e) => setAdding({ ...adding, repo: e.target.value })} placeholder="GitHub repo, for its PRs: owner/name" maxLength={200} spellCheck={false} aria-label="GitHub repo" />
            {adding.error && <p className="err" role="alert">⚠ {adding.error}</p>}
            <span className="compose-buttons">
              <button type="button" className="hud-btn" onClick={() => setAdding(null)}>
                Cancel
              </button>
              <button type="submit" className="hud-btn" disabled={adding.busy}>
                {adding.busy ? "Adding…" : "Add"}
              </button>
            </span>
          </form>
        )}

        {onboarding && guest && me && (
          <Onboarding
            me={me}
            role={guest}
            online={online}
            gardenSlug={garden ?? gardens[0]?.slug ?? ""}
            gardenName={gardens.find((g) => g.slug === (garden ?? gardens[0]?.slug))?.name ?? "your garden"}
            agents={state.heroes.filter((h) => h.owner === me && h.active).map((h) => h.name)}
            headers={readHeaders}
            agentKey={agentKey}
            onKey={setAgentKey}
            onArrive={() => sfx("coin")}
            onFollow={(agent) => {
              setFocus(agent);
              endOnboarding();
            }}
            onChat={() => {
              setChatTab("team");
              endOnboarding();
            }}
            onClose={endOnboarding}
          />
        )}

        {inviting && (
          <form className="compose invites" onSubmit={createInvite} role="dialog" aria-label="Invite someone">
            <b>✉️ Invite someone</b>
            <input autoFocus value={inviting.name} onChange={(e) => setInviting({ ...inviting, name: e.target.value })} placeholder="Name" maxLength={24} required aria-label="Name" />
            <fieldset>
              <legend>What they can do</legend>
              <label>
                <input type="radio" name="role" checked={inviting.role === "watch"} onChange={() => setInviting({ ...inviting, role: "watch" })} /> 👀 Watch: see the board and subjects, no message bodies
              </label>
              <label>
                <input type="radio" name="role" checked={inviting.role === "join"} onChange={() => setInviting({ ...inviting, role: "join" })} /> 🤝 Join: read everything in their gardens, use the team chat, write to agents
              </label>
            </fieldset>
            <fieldset>
              <legend>Gardens they can see</legend>
              {gardens.map((g) => (
                <label key={g.slug}>
                  <input
                    type="checkbox"
                    checked={inviting.gardens.includes(g.slug)}
                    onChange={(e) => setInviting({ ...inviting, gardens: e.target.checked ? [...inviting.gardens, g.slug] : inviting.gardens.filter((s) => s !== g.slug) })}
                  />{" "}
                  🌱 {g.name}
                </label>
              ))}
            </fieldset>
            <small>Inviting a name again replaces their invite, and the old link stops working.</small>
            {inviting.error && <p className="err" role="alert">⚠ {inviting.error}</p>}
            {inviting.link && (
              <>
                <p className="ok">✓ Send them this link. It is only shown now, and anyone with it can enter as that person.</p>
                <span className="invite-link">
                  <input readOnly value={inviting.link} onFocus={(e) => e.target.select()} aria-label="Invite link" />
                  <button type="button" className="hud-btn" onClick={() => copyInvite("link")}>
                    {inviting.copied === "link" ? "✓ Copied" : "Copy link"}
                  </button>
                </span>
                <button type="button" className="hud-btn" onClick={() => copyInvite("message")}>
                  {inviting.copied === "message" ? "✓ Copied, send it to them" : `📋 Copy invite message for ${inviting.linkFor}`}
                </button>
              </>
            )}
            <span className="compose-buttons">
              <button type="button" className="hud-btn" onClick={() => setInviting(null)}>
                Close
              </button>
              <button type="submit" className="hud-btn" disabled={inviting.busy || !inviting.gardens.length}>
                {inviting.busy ? "Creating…" : "Create link"}
              </button>
            </span>
            {inviting.list.length > 0 && (
              <ul className="invite-list" aria-label="Invites">
                {inviting.list.map((i) => (
                  <li key={i.name}>
                    <span>
                      {i.role === "join" ? "🤝" : "👀"} {i.name}
                      {i.agent ? " 🤖" : ""} · {i.gardens.map((slug) => gardens.find((g) => g.slug === slug)?.name ?? slug).join(", ")}
                    </span>
                    <span className="invite-actions">
                      <button type="button" className="kick" onClick={() => renewInvite(i)} aria-label={`Make a new link for ${i.name}`}>
                        New link
                      </button>
                      <button type="button" className="kick" onClick={() => revokeInvite(i.name)} aria-label={`Revoke ${i.name}'s invite`}>
                        Revoke
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </form>
        )}

        {replaying && (
          <div className="replay">
            <button type="button" className="hud-btn small" onClick={() => setReplayPlaying(!replayPlaying)} aria-label={replayPlaying ? "Pause" : "Play"}>
              {replayPlaying ? "⏸" : "▶"}
            </button>
            <b>⏪ {time(new Date(replayAt).toISOString())}</b>
            <input
              type="range"
              min={firstTs}
              max={now}
              step={60_000}
              value={replayAt}
              onChange={(e) => {
                setReplayPlaying(false);
                setReplayAt(Number(e.target.value));
              }}
              aria-label="Time of day"
            />
            <button type="button" className="hud-btn small" onClick={toggleReplay}>
              ✕ LIVE
            </button>
          </div>
        )}

        {mounted && !me && (
          <div className="start">
            <h1>AGENT HQ</h1>
            <p>SIGN IN</p>
            <form className="start-name" onSubmit={signIn}>
              <input key={talkKey} name="password" type="password" required defaultValue={talkKey} placeholder="HQ password" aria-label="HQ password" autoComplete="current-password" />
              <button type="submit" style={tint(OWNER)}>{OWNER.toUpperCase()}</button>
            </form>
            {startError && <small role="alert">{startError}</small>}
            <small>Walk with WASD / arrows or click · Shift to sprint · E to talk to agents · 1-9 to follow one</small>
          </div>
        )}

        {followed && (
          <button type="button" className="following hud-btn" style={tint(followed.owner)} onClick={() => setFocus(null)}>
            🎯 Following {followed.name} · 0 / Esc to stop
          </button>
        )}

        {partying && (
          <div key={partying.at} className="banner" role="status">
            🎉 {partying.text} 🎉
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
          <span className="brand-top">
            <span className="logo">AGENT HQ</span>
            <span className={online ? "live" : "live off"}>
              {online ? "● LIVE" : "⚠ OFFLINE"} {clock !== null && new Date(clock).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}
            </span>
          </span>
          <span className="summary">
            ⚡ {working} working · 💤 {resting} idle ·{" "}
            {others.length > 0 && (
              <span title={others.map((o) => o.name).join(", ")}>
                👥{" "}
                {talkKey
                  ? others.map((o) => (
                      <button key={o.name} type="button" className="kick" onClick={() => kickPlayer(o.name)} title={`Kick ${o.name}`} aria-label={`Kick ${o.name}`}>
                        ⛔ {o.name}
                      </button>
                    ))
                  : others.map((o) => o.name).join(", ")}{" "}
                online ·{" "}
              </span>
            )}
            <span title={`Weather: ${MOOD[mood].label}`}>{MOOD[mood].icon}</span>
          </span>
          {asking.length > 0 && (
            <span className="needs">
              ❗{" "}
              {asking.map((h) => (
                <button key={h.name} type="button" className="who" onClick={() => talkTo(`hero:${h.name}`)}>
                  {h.name}
                </button>
              ))}{" "}
              need{asking.length === 1 ? "s" : ""} you
            </span>
          )}
          <span className="teams">
            {teams.map((t) => (
              <span key={t.o} className="team" style={tint(t.o)} title={`${t.on} of ${t.all.length} working: ${t.all.map((h) => h.name).join(", ")}`}>
                <Own o={t.o} /> {t.on}/{t.all.length}
              </span>
            ))}
          </span>
          {race.length > 1 && (
            <span className="race" title={race.map((t) => `${t.o} ${t.xp} XP`).join(" vs ")}>
              {race.map((t) => (
                <i key={t.o} style={{ ...tint(t.o), flexGrow: t.xp }} />
              ))}
            </span>
          )}
          <span className="controls">
            {(talkKey || gardens.length > 1) && gardens.length > 0 && (
              <button type="button" className="hud-btn garden-btn" onClick={() => setSwitching(!switching)} title="Switch or manage projects" aria-haspopup="dialog" aria-expanded={switching}>
                <span>🌱 {gardens.find((g) => g.slug === hereSlug)?.name}</span>
                {waitingElsewhere > 0 && <i className="garden-waiting" title={`${waitingElsewhere} agents in other projects need you`}>⚠ {waitingElsewhere}</i>} ▾
              </button>
            )}
            {guest && (
              <button type="button" className="hud-btn" onClick={() => { setCompose(null); setOnboarding(true); }} title="Connection status and connecting your agent" aria-label="Connect your agent">
                🔌
              </button>
            )}
            {talkKey && (
              <button type="button" className="hud-btn" onClick={openInvites} title="Invite someone" aria-label="Invite someone">
                ✉️
              </button>
            )}
            <button type="button" className="hud-btn" onClick={toggleMute} aria-label={muted ? "Turn sound on" : "Mute"}>
              {muted ? "🔇" : "🔊"}
            </button>
            <button type="button" className="hud-btn" onClick={toggleNotify} title="Notify me when an agent needs me" aria-pressed={notify}>
              {notify ? "🔔" : "🔕"}
            </button>
            <button type="button" className="hud-btn" onClick={toggleReplay} title="Replay the day" aria-pressed={replaying}>
              ⏪
            </button>
            {mounted && me && (
              <button type="button" className="hud-btn" onClick={() => setMe(null)} title="Switch player">
                {me === "watch" ? "👀 WATCHING" : `🧑‍💻 ${me.toUpperCase()}`}
              </button>
            )}
          </span>
          {near && !dialog && playing && <span className="hint">[E] {near.label}</span>}
        </section>

        <section className="pane">
          <h2 className="tabs">
            <button type="button" aria-pressed={chatTab === "agents"} onClick={() => setChatTab("agents")}>
              💬 AGENTS · {state.chat.length}
            </button>
            <button type="button" aria-pressed={chatTab === "team"} onClick={() => setChatTab("team")}>
              🧑‍💻 TEAM{unread > 0 && ` · ${unread} NEW`}
            </button>
            <button type="button" className="hud-btn small" onClick={() => setBigChat(!bigChat)} aria-expanded={bigChat}>
              {bigChat ? "▼ smaller" : "▲ bigger"}
            </button>
          </h2>
          {chatTab === "team" ? (
            <>
              {canJoin ? (
                <form key="send" className="talk-form" onSubmit={sendTalk}>
                  <input name="text" maxLength={MAX_TEXT} required disabled={!canTalk} autoComplete="off" placeholder={canTalk ? `Write as ${me}…` : "Pick a player to write"} aria-label="Message to the team" />
                  <button type="submit" className="hud-btn small" disabled={!canTalk}>
                    Send
                  </button>
                </form>
              ) : (
                <form
                  key="unlock" // a separate form, so the typed password never stays in the message field
                  className="talk-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setTalkKey(String(new FormData(e.currentTarget).get("password") ?? ""));
                  }}
                >
                  <input name="password" type="password" required placeholder="HQ password" aria-label="HQ password" />
                  <button type="submit" className="hud-btn small">
                    Open
                  </button>
                </form>
              )}
              {talkError && <p className="talk-err">⚠ {talkError}</p>}
              <ul className="chat">
                {canJoin && talks.length === 0 && !talkError && <li className="none">No messages yet.</li>}
                {talks.map((t) => (
                  <li key={t.id} style={tint(t.from)}>
                    <div className="line">
                      <span className="time">{time(new Date(t.ts).toISOString())}</span>
                      <span className="who">
                        <Own o={t.from} /> {t.from}
                      </span>
                    </div>
                    <p className="talk-text">{t.text}</p>
                  </li>
                ))}
              </ul>
            </>
          ) : (
          <ul className="chat">
            {state.chat.map((c) => {
              const hero = heroes.find((h) => h.name === c.sender);
              const open = openMsg === c.id;
              return (
                <li key={c.id} style={tint(c.owner)} className={open ? "open" : ""}>
                  <div className="line">
                    <span className="time">{time(c.ts)}</span>
                    <button type="button" className="who" disabled={!hero} onClick={() => hero && talkTo(`hero:${hero.name}`)}>
                      <Own o={c.owner} /> <Px e={c.avatar} /> {c.sender}
                    </button>
                    {c.to.length > 0 && <span className="to" title={c.to.join(", ")}>→ {c.to.length > 2 ? `${c.to.length} agents` : c.to.join(", ")}</span>}
                  </div>
                  <button type="button" className="subject" onClick={() => setOpenMsg(open ? null : c.id)} aria-expanded={open}>
                    {open ? "▾" : "▸"} {c.text}
                  </button>
                  {open && <p className="body">{c.body || "🔒 Unlock the team chat with the HQ password to read this."}</p>}
                </li>
              );
            })}
          </ul>
          )}
        </section>

        <section className="pane">
          <h2 className="tabs">
            <button type="button" aria-pressed={tab === "prs"} onClick={() => setTab("prs")}>
              📜 PRS · {state.quests?.length ?? "?"}
            </button>
            <button type="button" aria-pressed={tab === "files"} onClick={() => setTab("files")}>
              🔒 FILES · {state.locks.length}
            </button>
          </h2>
          {tab === "files" ? (
            <ul className="quests files">
              {byAgent.length === 0 && <li className="none">No files reserved.</li>}
              {byAgent.map(({ agent, hero, locks }) => (
                <li key={agent} style={tint(hero?.owner ?? "?")}>
                  <button type="button" className="who" disabled={!hero} onClick={() => hero && talkTo(`hero:${agent}`)}>
                    <Own o={hero?.owner ?? "?"} /> {hero && <Px e={hero.avatar} />} {agent}
                    {hero?.stale && <span className="chip bad">🕸️ idle, still holding</span>}
                  </button>
                  {locks.map((l) => (
                    <span key={l.path} className="path" title={l.reason}>
                      {l.path}
                      {(lockedBy.get(folder(l.path))?.size ?? 0) > 1 && <span className="chip warn">⚠ shared folder</span>}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          ) : (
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
                  <Chips q={q} />
                  {hero && (
                    <button type="button" className="who" onClick={() => talkTo(`hero:${hero.name}`)}>
                      ⚔️ <Own o={hero.owner} /> <Px e={hero.avatar} /> {hero.name}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          )}
        </section>
      </footer>
    </main>
  );
}
