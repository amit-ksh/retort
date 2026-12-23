"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { shade } from "./palette";

// Small landscapes grown from a string. The same string always draws the same
// scene, so a dataset can be recognized by the place inside its bottle.

const SKIES = [[0, 1, 2, 3], [1, 2, 4, 5], [0, 1, 4, 3]];
const CLOUD = [8, 9, 10, 11, 12, 13];
const WATER = [0, 4, 5, 6, 7];
const HILL = [0, 1];

function seeded(text: string) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9;
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  };
}

/** Returns a function that colors one pixel. `level` is how much of the height is water. */
function grow(value: string, W: number, H: number, level?: number) {
  const rnd = seeded(value);
  const sky = SKIES[Math.floor(rnd() * SKIES.length)];
  const wild = 0.56 + rnd() * 0.16;
  const horizon = Math.round(H * (level === undefined ? wild : 1 - level));
  const unit = W / 96;
  const puffs = Array.from({ length: 26 }, () => {
    const t = rnd();
    return {
      x: t * W * 0.8,
      y: Math.min(horizon, H * 0.8) * (0.95 - rnd() * 0.75 * Math.sin(t * Math.PI)),
      r: (4 + rnd() * 9) * unit * (unit < 0.6 ? 1.5 : 1),
    };
  });
  const shift = rnd() * W * 0.4 - W * 0.08;
  const flip = rnd() > 0.5;
  const hills = [rnd() * 6, rnd() * 6, 2 + rnd() * 5];

  const above = (x0: number, y: number): [number[], number] => {
    const x = flip ? W - 1 - x0 : x0;
    const ridge = horizon - hills[2] * (0.6 + 0.4 * Math.sin(x * 0.09 + hills[0]) + 0.3 * Math.sin(x * 0.23 + hills[1]));
    if (y > ridge) return [HILL, 0.4];
    let light = -1;
    for (const p of puffs) {
      const dx = (x - p.x - shift) / p.r;
      const dy = (y - p.y) / p.r;
      if (dx * dx + dy * dy < 1) light = Math.max(light, 0.62 - dy * 0.34 + dx * 0.16 - (y / horizon) * 0.18);
    }
    return light >= 0 ? [CLOUD, light] : [sky, y / horizon];
  };
  return (x: number, y: number) => {
    if (y < horizon) return shade(...above(x, y), x, y);
    const depth = y - horizon;
    if (depth === 0) return shade(WATER, 1, x, y);
    const sx = Math.max(0, Math.min(W - 1, x + Math.round(Math.sin(y * 1.9) * (1 + depth * 0.12))));
    const [ramp, v] = above(sx, Math.max(0, horizon - 1 - Math.round(depth * 1.4)));
    return shade(WATER, ramp === CLOUD ? 0.35 + v * 0.55 : 0.12 + v * 0.2, x, y);
  };
}

export function Landscape({ value, level, className }: { value: string; level?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const { width: W, height: H } = ref.current!;
    const ctx = ref.current!.getContext("2d")!;
    const image = ctx.createImageData(W, H);
    const color = grow(value, W, H, level);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) image.data.set([...color(x, y), 255], (y * W + x) * 4);
    ctx.putImageData(image, 0, 0);
  }, [value, level]);
  return <canvas ref={ref} width={96} height={48} className={cn("pixels block bg-deep", className)} aria-hidden />;
}

const BW = 52;
const BH = 68;

/** A corked flask with a landscape inside. */
export function Bottle({ value, className }: { value: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    const image = ctx.createImageData(BW, BH);
    const color = grow(value, BW, 46);
    const cx = (BW - 1) / 2;
    const inside = (x: number, y: number) =>
      Math.hypot(x - cx, (y - 43) * 1.04) <= 23.4 || (y >= 9 && y < 26 && Math.abs(x - cx) <= (y < 12 ? 7 : 5.5));
    for (let y = 0; y < BH; y++) {
      for (let x = 0; x < BW; x++) {
        let c: number[] | undefined;
        if (y >= 2 && y < 10 && Math.abs(x - cx) <= 4.6 && !(y === 2 && Math.abs(x - cx) > 3.6)) {
          c = shade([9, 11, 12, 13], 0.85 - (x - cx + 4) / 11 - (y > 7 ? 0.2 : 0), x, y); // cork
        }
        if (inside(x, y) && y >= 9) {
          const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
          const shine = Math.hypot(x - cx, y - 43);
          c = edge
            ? shade([3, 6, 7], y < 26 ? 0.6 : 0.95 - (y - 20) / 60, x, y)
            : y < 22
              ? shade([1, 2, 3], 0.4 + (x < cx ? 0.3 : 0), x, y)
              : color(x, y - 21);
          if (!edge && shine > 18.4 && shine < 20.4 && x < cx - 7 && y < 40) c = shade([7, 13], 0.7, x, y);
        }
        if (c) image.data.set([...c, 255], (y * BW + x) * 4);
      }
    }
    ctx.putImageData(image, 0, 0);
  }, [value]);
  return <canvas ref={ref} width={BW} height={BH} className={cn("pixels block", className)} aria-hidden />;
}
