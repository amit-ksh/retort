"use client";

import { useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { count, dayLabel, percent, share } from "@/lib/utils";
import { Swatch } from "./shell";

type Day = { day: string; rented: number; owned: number };

function niceMax(n: number) {
  const step = 10 ** Math.floor(Math.log10(Math.max(n, 1)));
  return ([1, 2, 2.5, 5, 10].find((m) => m * step >= n) ?? 10) * step;
}

export function UsageChart({ days }: { days: Day[] }) {
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = niceMax(Math.max(...days.map((d) => d.rented + d.owned)));
  const ticks = [max, max / 2, 0];
  const hovered = active === null ? null : days[active];

  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === "Escape") setActive(null);
    if (!step) return;
    e.preventDefault();
    setActive((i) => Math.min(days.length - 1, Math.max(0, (i ?? days.length) + step)));
  };

  return (
    <figure>
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        <figcaption className="mr-2 font-display text-3xl font-semibold tracking-tight">Requests per day</figcaption>
        <div className="flex gap-4 text-sm text-ink-2">
          <span className="flex items-center gap-1.5">
            <Swatch kind="owned" /> Owned
          </span>
          <span className="flex items-center gap-1.5">
            <Swatch kind="rented" /> Rented
          </span>
        </div>
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setTable(!table)}>
          {table ? "Show chart" : "Show table"}
        </Button>
      </div>

      {table ? (
        <div className="h-[290px] overflow-y-auto" tabIndex={0} role="region" aria-label="Requests per day">
          <table className="w-full text-sm tabular-nums">
            <thead className="sticky top-0 bg-deep text-left text-ink-2">
              <tr>
                <th className="py-1.5 font-medium">Day</th>
                <th className="py-1.5 text-right font-medium">Owned</th>
                <th className="py-1.5 text-right font-medium">Rented</th>
                <th className="py-1.5 text-right font-medium">Owned share</th>
              </tr>
            </thead>
            <tbody>
              {days.toReversed().map((d) => (
                <tr key={d.day} className="border-t border-line">
                  <td className="py-1.5">{dayLabel(d.day)}</td>
                  <td className="py-1.5 text-right">{count(d.owned)}</td>
                  <td className="py-1.5 text-right">{count(d.rented)}</td>
                  <td className="py-1.5 text-right">{percent(share(d.owned, d.rented))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-[auto_1fr] gap-x-3">
          <div className="flex h-64 flex-col justify-between text-right text-xs text-ink-3 tabular-nums" aria-hidden>
            {ticks.map((t) => (
              <span key={t} className="-my-2">
                {count(t)}
              </span>
            ))}
          </div>
          <div
            role="group"
            tabIndex={0}
            aria-label="Requests per day, owned and rented. Use the left and right arrow keys to read each day."
            className="relative h-64"
            onKeyDown={onKey}
            onBlur={() => setActive(null)}
            onPointerLeave={() => setActive(null)}
          >
            <div className="absolute inset-0 flex flex-col justify-between" aria-hidden>
              {ticks.map((t) => (
                <span key={t} className="h-px bg-line" />
              ))}
            </div>
            <div className="absolute inset-0 flex" aria-hidden>
              {days.map((d, i) => (
                <div
                  key={d.day}
                  className="flex min-w-0 flex-1 flex-col grow items-center justify-end gap-[2px] px-[1.5px] transition-opacity"
                  style={{ opacity: active === null || active === i ? 1 : 0.45, animationDelay: `${i * 14}ms` }}
                  onPointerEnter={() => setActive(i)}
                >
                  {d.rented > 0 && (
                    <span
                      className="tex-ember w-full"
                      style={{ height: `${(d.rented / max) * 100}%` }}
                    />
                  )}
                  {d.owned > 0 && (
                    <span
                      className={"tex-jade w-full"}
                      style={{ height: `${(d.owned / max) * 100}%` }}
                    />
                  )}
                </div>
              ))}
            </div>
            {hovered && active !== null && (
              <div
                className="pointer-events-none absolute top-0 z-10 w-40 pix bg-white px-4 py-3 text-sm text-deep [--p:2px]"
                style={
                  active < days.length / 2
                    ? { left: `calc(${((active + 1) / days.length) * 100}% + 6px)` }
                    : { right: `calc(${((days.length - active) / days.length) * 100}% + 6px)` }
                }
              >
                <p>{dayLabel(hovered.day)}</p>
                {(["owned", "rented"] as const).map((k) => (
                  <p key={k} className="flex items-center gap-2">
                    <Swatch kind={k} className="size-2.5" />
                    <strong className="font-semibold">{count(hovered[k])}</strong>
                    <span>{k}</span>
                  </p>
                ))}
              </div>
            )}
            <p className="sr-only" aria-live="polite">
              {hovered && `${dayLabel(hovered.day)}: ${hovered.owned} owned, ${hovered.rented} rented`}
            </p>
          </div>
          <span />
          <div className="mt-2 flex justify-between text-xs text-ink-3" aria-hidden>
            {[0, 10, 20, days.length - 1].map((i) => (
              <span key={i}>{days[i] && dayLabel(days[i].day)}</span>
            ))}
          </div>
        </div>
      )}
    </figure>
  );
}
