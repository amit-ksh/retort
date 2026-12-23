"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { MASKS } from "./logo-mask";
import { CLOUD, LAKE, shade } from "./palette";

// The name standing in water. Cloud above the line, rippling lake below it.
// scripts/logo.py cuts the letters and bakes the still version shown until this runs.

const rows = MASKS.word;
const w = rows[0].length;
const h = rows.length;
const REST = 0.38; // How deep the letters stand.

type Props = {
  /** Floods once to the resting line. */
  motion?: "play";
  /** CSS pixels per logo pixel, or "fluid" to fill the parent's width. */
  size?: number | "fluid";
  className?: string;
};

export function Logo({ motion, size = 2, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d")!;
    const image = ctx.createImageData(w, h);
    const start = performance.now();
    const draw = () => {
      const t = (performance.now() - start) / 1000;
      const level = motion ? REST * Math.min(1, t / 1.4) : REST;
      const top = Math.round(h * (1 - level));
      image.data.fill(0);
      for (let y = 0; y < h; y++) {
        const k = y - top;
        const shift = k < 0 ? 0 : Math.round(Math.sin(k * 1.75 + 0.6 - t * 2.6) * 1.4 * Math.min(1, 0.35 + k / (h - top)));
        for (let x = 0; x < w; x++) {
          if (rows[y][x - shift] !== "#") continue;
          const c =
            k < 0
              ? shade(CLOUD, 0.95 - (y / (h * 0.62)) * 0.65, x, y)
              : shade(LAKE, k === 0 ? 1 : 0.9 - (k / (h - top)) * 0.7, x, y);
          image.data.set([...c, 255], (y * w + x) * 4);
        }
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
      width={w}
      height={h}
      role="img"
      aria-label="Retort"
      className={cn("pixels block shrink-0", className)}
      style={{
        width: size === "fluid" ? "100%" : w * size,
        aspectRatio: `${w} / ${h}`,
        background: "url(/art/logo-word.png) 0 0 / 100% 100%",
      }}
    />
  );
}
