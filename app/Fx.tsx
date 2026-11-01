"use client";

import { useEffect, useRef } from "react";

// Ambient effects drawn on low-res canvases (same pixel grid as the ground) by one shared animation loop.
// HQ passes a fresh scene on every render; the loop reads the latest one, so effects never re-render React.

type Point = { left: number; top: number };
// A hole cut into the night: center and radius in ground pixels.
type Light = Point & { r: number };
export type Scene = {
  night: "day" | "dusk" | "night";
  lights: Light[]; // lamps, lanterns, campfire, rocket
};

const GH = 240; // rows, as the ground
// The darkness, and its pixel-stepped light pools: full light, half, a faint rim.
const DARK = { night: "rgba(5, 8, 40, 0.66)", dusk: "rgba(80, 30, 90, 0.24)" };
const STEPS: [number, number][] = [[0, 1], [0.45, 1], [0.45, 0.6], [0.72, 0.6], [0.72, 0.25], [1, 0]];

export default function Fx({ ratio, scene }: { ratio: number; scene: Scene }) {
  const air = useRef<HTMLCanvasElement>(null);
  const live = useRef(scene);
  live.current = scene;

  useEffect(() => {
    const a = air.current?.getContext("2d");
    if (!a) return;
    const W = Math.round(GH * ratio);
    // With reduced motion: no particles, and the light is redrawn once a second instead of flickering.
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const xy = (p: Point) => [(p.left / 100) * W, (p.top / 100) * GH] as const;
    let raf = 0;
    let drawn = -Infinity;

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame); // browsers pause this in hidden tabs
      if (still && t - drawn < 1000) return;
      drawn = t;
      const s = live.current;
      a.clearRect(0, 0, W, GH);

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
  return <canvas ref={air} className="fx air" width={W} height={GH} aria-hidden />;
}
