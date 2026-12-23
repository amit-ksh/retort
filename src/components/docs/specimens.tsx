"use client";

import { useEffect, useState } from "react";
import { Dissolve } from "@/components/brand/dissolve";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

/** Drag between a painting and its dithered version. */
export function Compare() {
  const [x, setX] = useState(50);
  return (
    <div>
      <div className="pix relative aspect-video bg-deep [--p:8px]">
        {/* eslint-disable @next/next/no-img-element */}
        <img src="/art/hero-painting.webp" alt="The painting" className="absolute inset-0 size-full object-cover" />
        <img src="/art/hero.png" alt="The same scene in 14 colors" className="pixels absolute inset-0 size-full object-cover" style={{ clipPath: `inset(0 0 0 ${x}%)` }} />
        <i className="absolute inset-y-0 -ml-0.5 w-1 bg-white" style={{ left: `${x}%` }} />
      </div>
      <input type="range" value={x} onChange={(e) => setX(Number(e.target.value))} aria-label="Compare the painting with the dithered version" className="mt-4 h-8 w-full accent-owned" />
    </div>
  );
}

export function Replay() {
  const [n, setN] = useState(0);
  return (
    <div className="scope-dark pix tex-deep flex min-h-[380px] flex-col items-center justify-center gap-10 p-8 [--p:8px]">
      <div className="w-full max-w-[820px]">
        <Logo key={n} motion="play" size="fluid" />
      </div>
      <Button className="bg-white text-deep hover:bg-[#ffebcf]" onClick={() => setN(n + 1)}>
        Flood it again
      </Button>
    </div>
  );
}

export function FloodDemo() {
  const [run, setRun] = useState(0);
  return (
    <div className="tile relative flex flex-col items-start p-7">
      <h3 className="font-display text-2xl font-semibold tracking-tight">Flood</h3>
      <p className="mt-2 mb-6 text-ink-2">Every accepted or corrected answer rains into the next one. Discarding does not.</p>
      <Button className="mt-auto" onClick={() => setRun(run + 1)}>
        Accept answer
      </Button>
      <Dissolve run={run} />
    </div>
  );
}

const TOKENS: [name: string, use: string, text?: boolean][] = [
  ["paper", "Page"], ["surface", "Panels"], ["sunken", "Wells"], ["ink", "Text", true], ["ink-2", "Second text", true], ["ink-3", "Hints", true],
  ["rented", "Rented marks", true], ["rented-ink", "Rented text", true], ["owned", "Owned marks", true], ["owned-ink", "Owned text", true], ["critical", "Errors", true], ["line-strong", "Control borders", true],
];
const luminance = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

/** Reads the live tokens, so the numbers cannot drift from the code. */
export function Tokens() {
  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => {
    const read = () => {
      const css = getComputedStyle(document.documentElement);
      setValues(Object.fromEntries(TOKENS.map(([n]) => [n, css.getPropertyValue(`--${n}`).trim().replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3")])));
    };
    read();
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
      {TOKENS.map(([name, use, text]) => {
        const hex = values[name];
        const [a, b] = hex && text ? [luminance(hex), luminance(values.surface)].sort((p, q) => q - p) : [];
        return (
          <li key={name} className="tile p-3 pb-4">
            <div className="pix h-24 [--p:3px]" style={{ background: `var(--${name})` }} />
            <p className="mt-3 px-1 font-semibold">{use}</p>
            <p className="payload px-1 text-ink-2">--{name}</p>
            <p className="px-1 text-sm text-ink-2">
              {hex ?? "\u00a0"}
              {a !== undefined && `, ${((a + 0.05) / (b + 0.05)).toFixed(1)} to 1`}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
