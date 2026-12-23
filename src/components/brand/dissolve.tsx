"use client";

import { useEffect, useRef } from "react";
import { LAKE, shade } from "./palette";

const CELL = 12;
const STEPS = 9;

/** Floods its parent with pixels, then clears, each time `run` changes. */
export function Dissolve({ run }: { run: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!run || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = ref.current!;
    const w = (canvas.width = Math.ceil(canvas.clientWidth / CELL));
    const h = (canvas.height = Math.ceil(canvas.clientHeight / CELL));
    const ctx = canvas.getContext("2d")!;
    // Rain fills from the top. Each cell gets its own small delay.
    const order = Array.from({ length: w * h }, (_, i) => Math.floor(i / w) / h / 2 + Math.random() / 2);
    let step = 0;
    const timer = setInterval(() => {
      step++;
      const filling = step <= STEPS;
      const t = (filling ? step : step - STEPS) / STEPS;
      ctx.clearRect(0, 0, w, h);
      order.forEach((o, i) => {
        if (o < t !== filling) return;
        const [x, y] = [i % w, Math.floor(i / w)];
        ctx.fillStyle = `rgb(${shade(LAKE, 0.9 - (y / h) * 0.7, x, y).join(" ")})`;
        ctx.fillRect(x, y, 1, 1);
      });
      if (step === STEPS * 2) {
        ctx.clearRect(0, 0, w, h);
        clearInterval(timer);
      }
    }, 32);
    return () => {
      clearInterval(timer);
      ctx.clearRect(0, 0, w, h);
    };
  }, [run]);
  return <canvas ref={ref} className="pixels pointer-events-none absolute inset-0 z-10 size-full" aria-hidden />;
}
