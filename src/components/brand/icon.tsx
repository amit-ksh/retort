"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { MASKS } from "./logo-mask";
import { CLOUD, LAKE, shade } from "./palette";

// The R standing on the lake. scripts/logo.py draws the same picture for the
// favicon and app icons, and bakes the still shown until this runs.

const N = 32;
const SHORE = 24; // Row the letter stands on.
const SKY = [0, 0, 1, 2];
const REFLECTION = [9, 10, 11];
const SUNK = [5, 6, 7];
const letter = MASKS.icon;
const H = letter.length;
const W = letter[0].length;
const LEFT = (N - W) >> 1;
const TOP = SHORE - H;
const CORNERS = [3, 1, 1];

const inside = (row: number, col: number) => letter[row]?.[col] === "#";

function pixel(x: number, y: number, line: number, t: number) {
  const k = y - line;
  if (k < 0) {
    return inside(y - TOP, x - LEFT)
      ? shade(CLOUD, 1 - ((y - TOP) / H) * 0.7, x - LEFT, y - TOP)
      : shade(SKY, (y / SHORE) * 0.9, x, y);
  }
  if (k === 0) return shade(LAKE, 1, x, y);
  const depth = k / (N - line);
  const col = x - LEFT - Math.round(Math.sin(k * 1.75 + 0.6 - t * 2.6) * 1.3);
  if (y < SHORE) return inside(y - TOP, col) ? shade(SUNK, 1 - depth, x, y) : shade(LAKE, 0.5 - depth * 0.4, x, y);
  const row = H - 1 - Math.floor((y - SHORE) * 1.25);
  return line === SHORE && inside(row, col)
    ? shade(REFLECTION, 0.75 - depth * 0.6, x, y)
    : shade(LAKE, 0.75 - depth * 0.75, x, y);
}

type Props = {
  /** "loop" lets the water rise and fall while something loads. */
  motion?: "loop";
  /** CSS pixels per icon pixel. */
  size?: number;
  className?: string;
};

export function Icon({ motion, size = 2, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d")!;
    const image = ctx.createImageData(N, N);
    const start = performance.now();
    const draw = () => {
      const t = (performance.now() - start) / 1000;
      const line = motion ? Math.round(SHORE - (0.5 - 0.5 * Math.cos(t * 2.4)) * (H + 1)) : SHORE;
      for (let y = 0; y < N; y++) {
        const cut = CORNERS[Math.min(y, N - 1 - y)] ?? 0;
        for (let x = cut; x < N - cut; x++) image.data.set([...pixel(x, y, line, t), 255], (y * N + x) * 4);
      }
      ctx.putImageData(image, 0, 0);
      canvas.style.background = "none";
    };
    draw();
    const timer = setInterval(draw, 110);
    return () => clearInterval(timer);
  }, [motion]);

  return (
    <canvas
      ref={ref}
      width={N}
      height={N}
      role="img"
      aria-label="Retort"
      className={cn("pixels block shrink-0", className)}
      style={{ width: N * size, height: N * size, background: "url(/art/logo-icon.png) 0 0 / 100% 100%" }}
    />
  );
}
