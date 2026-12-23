import { Check, X } from "lucide-react";
import { cn, percent } from "@/lib/utils";
import { gatePasses, type Gate } from "../../../convex/lib/gates";

// A dot plot, because the scale does not start at zero: position carries the
// score and nothing is drawn from a baseline that is not there.
export function Gates({ gates }: { gates: Gate[] }) {
  const low = Math.min(...gates.flatMap((g) => [g.rented, g.owned, g.minimum]));
  const floor = Math.max(0, Math.floor((low - 0.02) * 20) / 20);
  const at = (v: number) => `${((v - floor) / (1 - floor)) * 100}%`;
  return (
    <div>
      <ul className="space-y-5">
        {gates.map((g) => {
          const pass = gatePasses(g);
          return (
            <li key={g.name}>
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-medium">{g.name}</span>
                <span className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap", !pass && "text-critical")}>
                  {pass ? <Check className="size-4 self-center" aria-hidden /> : <X className="size-4 self-center" aria-hidden />}
                  <strong className="font-semibold tabular-nums">{percent(g.owned, 1)}</strong>
                  <span className={pass ? "text-ink-2" : ""}>
                    {pass ? "clears" : "misses"} {percent(g.minimum, 1)}
                  </span>
                </span>
              </div>
              <div className="relative mx-2 mt-2 h-6" aria-hidden>
                <span className="absolute inset-x-0 top-1/2 h-px bg-line-strong" />
                {/* The passing zone starts at the gate. */}
                <span
                  className="absolute top-1/2 right-0 h-2 -translate-y-1/2 bg-owned-wash"
                  style={{ left: at(g.minimum) }}
                />
                <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-ink" style={{ left: at(g.minimum) }} />
                <span
                  className="absolute top-1/2 size-3 -translate-1/2 bg-rented ring-2 ring-surface"
                  style={{ left: at(g.rented) }}
                />
                <span
                  className={cn("absolute top-1/2 size-4 -translate-1/2 ring-2 ring-surface", pass ? "bg-owned" : "bg-critical")}
                  style={{ left: at(g.owned) }}
                />
              </div>
              <span className="sr-only">Rented model scored {percent(g.rented, 1)}.</span>
            </li>
          );
        })}
      </ul>
      <div className="mx-2 mt-2 flex justify-between text-sm text-ink-3 tabular-nums" aria-hidden>
        <span>{percent(floor)}</span>
        <span>100%</span>
      </div>
      <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">
        <span className="inline-flex items-center gap-2"><i className="size-3 bg-owned" /> Yours</span>
        <span className="inline-flex items-center gap-2"><i className="size-2.5 bg-rented" /> Rented</span>
        <span className="inline-flex items-center gap-2"><i className="h-3.5 w-0.5 bg-ink" /> Gate</span>
      </p>
    </div>
  );
}
