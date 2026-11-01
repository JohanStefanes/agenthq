"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { Weather } from "@/lib/mood";

// Ambient effects drawn on low-res canvases (same pixel grid as the ground) by one shared animation loop.
// HQ passes a fresh scene on every render; the loop reads the latest one, so effects never re-render React.

type Point = { left: number; top: number };
// A hole cut into the night: center and radius in ground pixels.
type Light = Point & { r: number };
export type Scene = {
  night: "day" | "dusk" | "night";
  lights: Light[]; // lamps, lanterns, campfire, rocket
  mood: Weather;
  lake: Point & { rx: number; ry: number }; // in % of the map
  sea: number; // water right of this %
  fishing: Point[]; // idle agents with a rod
  glow: Point[]; // forest and lake spots where fireflies live
  flowers: Point[]; // where butterflies flutter
  smoke: Point[]; // chimneys and the campfire
  sparks: Point | null; // the bug-fixing workshop, while someone works there
  rocket: Point | null; // set while the rocket launches: pours out smoke
  clear: boolean; // a clear night: shooting stars
  aurora: boolean; // and now and then an aurora
};

const GH = 240; // rows, as the ground
// How many cloud shadows drift over the ground in each weather.
const SHADOWS: Record<Weather, number> = { rain: 4, clouds: 4, sun: 2, rainbow: 2 };
// A flat ring of pixels, for ripples and splashes.
function ring(g: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number) {
  g.fillStyle = `rgba(220, 240, 255, ${alpha})`;
  g.fillRect(Math.round(x - r), Math.round(y), 1, 1);
  g.fillRect(Math.round(x + r), Math.round(y), 1, 1);
  g.fillRect(Math.round(x - r + 1), Math.round(y - 1), Math.max(1, 2 * r - 1), 1);
  g.fillRect(Math.round(x - r + 1), Math.round(y + 1), Math.max(1, 2 * r - 1), 1);
}
const WING = ["#ffb347", "#ff8ad8", "#ffffff", "#9fd8ff"];
// The darkness, and its pixel-stepped light pools: full light, half, a faint rim.
const DARK = { night: "rgba(5, 8, 40, 0.66)", dusk: "rgba(80, 30, 90, 0.24)" };
const STEPS: [number, number][] = [[0, 1], [0.45, 1], [0.45, 0.6], [0.72, 0.6], [0.72, 0.25], [1, 0]];

// A short-lived pixel: smoke, dust, spark or footprint.
type Bit = { x: number; y: number; vx: number; vy: number; age: number; life: number; kind: "smoke" | "dust" | "spark" | "print" };
const CAP = { smoke: 60, dust: 40, spark: 40, print: 80 };

// `player` is your own figure: its position and walk state are read straight from the DOM, as the movement loop writes them.
export default function Fx({ ratio, scene, player }: { ratio: number; scene: Scene; player: RefObject<HTMLDivElement | null> }) {
  const air = useRef<HTMLCanvasElement>(null);
  const ground = useRef<HTMLCanvasElement>(null);
  const live = useRef(scene);
  live.current = scene;

  useEffect(() => {
    const a = air.current?.getContext("2d");
    const gr = ground.current?.getContext("2d");
    if (!a || !gr) return;
    const W = Math.round(GH * ratio);
    // With reduced motion: no particles, and the light is redrawn once a second instead of flickering.
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const xy = (p: Point) => [(p.left / 100) * W, (p.top / 100) * GH] as const;
    let raf = 0;
    let drawn = -Infinity;
    let last = performance.now();
    const rnd = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
    // Particle pools are fixed-size, so nothing grows without bound.
    const shimmer = Array.from({ length: 50 }, () => ({ x: 0, y: 0, life: 0 }));
    const ripples: { x: number; y: number; age: number }[] = [];
    let nextRipple = 0;
    const flies = Array.from({ length: 24 }, (_, i) => ({ home: i, phase: rnd(0, 6.3) }));
    const wings = Array.from({ length: 6 }, (_, i) => ({ home: i, phase: rnd(0, 6.3) }));
    const inWater = (x: number, y: number) => {
      const { lake, sea } = live.current;
      const p = { left: (x / W) * 100, top: (y / GH) * 100 };
      return p.left > sea + 2.5 || ((p.left - lake.left) / lake.rx) ** 2 + ((p.top - lake.top) / lake.ry) ** 2 < 0.8;
    };
    const bits: Bit[] = [];
    const count = { smoke: 0, dust: 0, spark: 0, print: 0 };
    const emit = (b: Omit<Bit, "age">) => {
      if (count[b.kind] >= CAP[b.kind]) return;
      count[b.kind]++;
      bits.push({ ...b, age: 0 });
    };
    let nextSmoke = 0;
    let nextSpark = 0;
    let nextDust = 0;
    let lastPrint = { x: -99, y: -99 };
    let nextLaunchSmoke = 0;
    let star: { x: number; y: number; age: number } | null = null;
    let nextStar = performance.now() + rnd(3000, 8000);
    let foot = 1;
    const clouds = Array.from({ length: 4 }, (_, i) => ({ x: rnd(0, W), y: rnd(10, GH - 10), r: rnd(28, 46), v: rnd(3, 6) * (i % 2 ? 1 : 0.7) }));

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame); // browsers pause this in hidden tabs
      if (still && t - drawn < 1000) return;
      drawn = t;
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const s = live.current;
      a.clearRect(0, 0, W, GH);
      gr.clearRect(0, 0, W, GH);

      // Cloud shadows: soft dark blobs drifting with the wind, flattened to lie on the ground.
      if (s.night !== "night") {
        gr.save();
        gr.scale(1, 0.6);
        for (const c of clouds.slice(0, SHADOWS[s.mood])) {
          c.x = c.x + c.v * dt * (s.mood === "rain" ? 2 : 1);
          if (c.x - c.r > W) c.x = -c.r;
          const y = c.y / 0.6;
          const g = gr.createRadialGradient(c.x, y, 0, c.x, y, c.r);
          g.addColorStop(0, "rgba(10, 20, 30, 0.2)");
          g.addColorStop(0.6, "rgba(10, 20, 30, 0.2)");
          g.addColorStop(0.6, "rgba(10, 20, 30, 0.1)");
          g.addColorStop(1, "rgba(10, 20, 30, 0)");
          gr.fillStyle = g;
          gr.fillRect(c.x - c.r, y - c.r, 2 * c.r, 2 * c.r);
        }
        gr.restore();
      }

      if (!still) {
        // Water shimmer: short-lived bright pixels on the lake and the sea.
        for (const p of shimmer) {
          p.life -= dt;
          if (p.life <= 0) {
            const x = rnd(0, W);
            const y = rnd(0, GH);
            if (!inWater(x, y)) continue;
            Object.assign(p, { x: Math.round(x), y: Math.round(y), life: rnd(0.6, 1.8) });
          }
          gr.fillStyle = `rgba(230, 245, 255, ${Math.min(0.7, p.life * 0.6)})`;
          gr.fillRect(p.x, p.y, 2, 1);
        }
        // Ripples where idle agents fish.
        if (t > nextRipple && s.fishing.length && ripples.length < 12) {
          const f = s.fishing[Math.floor(rnd(0, s.fishing.length))];
          const [x, y] = xy({ left: f.left + 2.5, top: f.top + 5 });
          ripples.push({ x, y, age: 0 });
          nextRipple = t + rnd(700, 1600);
        }
        // New smoke, sparks, dust and footprints.
        if (t > nextSmoke) {
          for (const p of s.smoke) {
            const [x, y] = xy(p);
            emit({ kind: "smoke", x: x + rnd(-1, 1), y, vx: rnd(1, 4), vy: rnd(-9, -6), life: rnd(2, 3) });
          }
          nextSmoke = t + 350;
        }
        if (s.rocket && t > nextLaunchSmoke) {
          const [x, y] = xy(s.rocket);
          for (let i = 0; i < 3; i++) emit({ kind: "smoke", x: x + rnd(-4, 4), y: y + rnd(-2, 4), vx: rnd(-10, 10), vy: rnd(-4, 2), life: rnd(1.2, 2.2) });
          nextLaunchSmoke = t + 40;
        }
        if (s.sparks && t > nextSpark) {
          const [x, y] = xy(s.sparks);
          for (let i = 0; i < 3; i++) emit({ kind: "spark", x, y, vx: rnd(-22, 22), vy: rnd(-34, -16), life: rnd(0.4, 0.8) });
          nextSpark = t + rnd(120, 400);
        }
        const el = player.current;
        if (el) {
          const [x, y] = xy({ left: parseFloat(el.style.left), top: parseFloat(el.style.top) + 3.5 });
          if (el.dataset.walk === "2" && t > nextDust) {
            emit({ kind: "dust", x: x + rnd(-2, 2), y, vx: rnd(-6, 6), vy: rnd(-5, -2), life: rnd(0.3, 0.6) });
            nextDust = t + 50;
          }
          if (s.mood === "rain" && el.dataset.walk && Math.hypot(x - lastPrint.x, y - lastPrint.y) > 3) {
            foot = -foot;
            emit({ kind: "print", x: x + foot, y, vx: 0, vy: 0, life: 6 });
            lastPrint = { x, y };
          }
        }
        for (let i = ripples.length - 1; i >= 0; i--) {
          const r = ripples[i];
          r.age += dt;
          if (r.age > 1.4) ripples.splice(i, 1);
          else ring(gr, r.x, r.y, 1 + Math.floor(r.age * 4), 0.6 - r.age * 0.4);
        }
      }

      if (s.night !== "day") {
        a.fillStyle = DARK[s.night];
        a.fillRect(0, 0, W, GH);
        a.globalCompositeOperation = "destination-out";
        for (const l of s.lights) {
          const [x, y] = xy(l);
          const r = l.r * (still ? 1 : 1 + 0.05 * Math.sin(t / 170 + x)); // a gentle flicker
          const g = a.createRadialGradient(x, y, 0, x, y, r);
          for (const [at, alpha] of STEPS) g.addColorStop(at, `rgba(0, 0, 0, ${alpha})`);
          a.fillStyle = g;
          a.fillRect(x - r, y - r, 2 * r, 2 * r);
        }
        a.globalCompositeOperation = "source-over";
        // Warm light inside the pools.
        for (const l of s.lights) {
          const [x, y] = xy(l);
          const g = a.createRadialGradient(x, y, 0, x, y, l.r * 0.72);
          g.addColorStop(0, "rgba(255, 180, 90, 0.16)");
          g.addColorStop(1, "rgba(255, 180, 90, 0)");
          a.fillStyle = g;
          a.fillRect(x - l.r, y - l.r, 2 * l.r, 2 * l.r);
        }
      }

      if (!still && s.night === "night" && s.aurora) {
        // Aurora: wavy green-to-teal curtains across the top of the sky, in 2-pixel columns.
        for (let x = 0; x < W; x += 2) {
          const y = Math.round(8 + Math.sin(x / 23 + t / 2200) * 6 + Math.sin(x / 9 + t / 1300) * 2);
          const hue = 150 + Math.sin(x / 40 + t / 5000) * 30;
          a.fillStyle = `hsla(${hue}, 90%, 60%, ${0.1 + 0.07 * Math.sin(x / 15 + t / 900)})`;
          a.fillRect(x, y, 2, 16 + Math.round(Math.sin(x / 31) * 5));
        }
      }
      if (!still && s.night === "night" && s.clear) {
        // Now and then a shooting star streaks down the sky with a fading tail.
        if (!star && t > nextStar) star = { x: rnd(W * 0.3, W), y: rnd(0, GH * 0.3), age: 0 };
        if (star) {
          star.age += dt;
          star.x -= 170 * dt;
          star.y += 70 * dt;
          for (let i = 0; i < 8; i++) {
            a.fillStyle = `rgba(255, 255, 230, ${(1 - i / 8) * (1 - star.age / 0.8)})`;
            a.fillRect(Math.round(star.x + i * 2.4), Math.round(star.y - i), 1, 1);
          }
          if (star.age > 0.8) {
            star = null;
            nextStar = t + rnd(5000, 14000);
          }
        }
      }

      if (!still) {
        // Move and draw every short-lived pixel: on the ground (dust, footprints) or in the air (smoke, sparks).
        const dim = s.night === "night" ? 0.5 : 1;
        for (let i = bits.length - 1; i >= 0; i--) {
          const b = bits[i];
          b.age += dt;
          if (b.age > b.life) {
            count[b.kind]--;
            bits.splice(i, 1);
            continue;
          }
          const left = 1 - b.age / b.life;
          if (b.kind === "spark") b.vy += 70 * dt; // sparks fall back down
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          const x = Math.round(b.x);
          const y = Math.round(b.y);
          if (b.kind === "smoke") {
            const r = 1 + Math.floor((b.age / b.life) * 3);
            a.fillStyle = `rgba(205, 205, 215, ${0.4 * left * dim})`;
            a.fillRect(x - Math.floor(r / 2), y, r, r);
          } else if (b.kind === "spark") {
            a.fillStyle = left > 0.5 ? "#fff3a0" : "#ff9a3c";
            a.fillRect(x, y, 1, 1);
          } else if (b.kind === "dust") {
            gr.fillStyle = `rgba(210, 190, 150, ${0.6 * left})`;
            gr.fillRect(x, y, 2, 1);
          } else {
            gr.fillStyle = `rgba(55, 40, 25, ${0.5 * left})`;
            gr.fillRect(x, y, 1, 1);
          }
        }

        // Fireflies at dusk and night, blinking near the forest and the lake.
        if (s.night !== "day" && s.glow.length)
          for (const f of flies) {
            const home = s.glow[f.home % s.glow.length];
            const [hx, hy] = xy(home);
            const x = Math.round(hx + Math.sin(t / 1400 + f.phase) * 7);
            const y = Math.round(hy + Math.cos(t / 1100 + f.phase * 1.3) * 4);
            const on = Math.max(0, Math.sin(t / 380 + f.phase * 3));
            a.fillStyle = `rgba(220, 255, 120, ${on * 0.25})`;
            a.fillRect(x - 1, y - 1, 3, 3);
            a.fillStyle = `rgba(240, 255, 160, ${on})`;
            a.fillRect(x, y, 1, 1);
          }
        // Butterflies by day around the flowers, wings opening and closing.
        if (s.night === "day" && s.mood !== "rain" && s.flowers.length)
          for (const b of wings) {
            const [hx, hy] = xy(s.flowers[b.home % s.flowers.length]);
            const x = Math.round(hx + Math.sin(t / 900 + b.phase) * 9);
            const y = Math.round(hy - 4 + Math.sin(t / 600 + b.phase * 2) * 4);
            a.fillStyle = WING[b.home % WING.length];
            if (Math.sin(t / 90 + b.phase) > 0) a.fillRect(x - 1, y, 3, 1);
            else a.fillRect(x, y - 1, 1, 2);
          }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [ratio]);

  const W = Math.round(GH * ratio);
  return (
    <>
      <canvas ref={ground} className="fx ground-fx" width={W} height={GH} aria-hidden />
      <canvas ref={air} className="fx air" width={W} height={GH} aria-hidden />
    </>
  );
}
