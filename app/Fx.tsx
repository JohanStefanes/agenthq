"use client";

import { useEffect, useRef } from "react";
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
};

const GH = 240; // rows, as the ground
// How many cloud shadows drift over the ground in each weather.
const SHADOWS: Record<Weather, number> = { rain: 4, clouds: 4, sun: 2, rainbow: 2 };
// The darkness, and its pixel-stepped light pools: full light, half, a faint rim.
const DARK = { night: "rgba(5, 8, 40, 0.66)", dusk: "rgba(80, 30, 90, 0.24)" };
const STEPS: [number, number][] = [[0, 1], [0.45, 1], [0.45, 0.6], [0.72, 0.6], [0.72, 0.25], [1, 0]];

export default function Fx({ ratio, scene }: { ratio: number; scene: Scene }) {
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
