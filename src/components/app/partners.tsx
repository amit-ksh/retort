"use client";

import { useQuery } from "convex/react";
import { HedraKey, useHedraKey } from "@/components/app/hedra-key";
import { Badge } from "@/components/ui/badge";
import { api } from "../../../convex/_generated/api";

const FEATURES = [
  { id: "calls", name: "Phone calls", partner: "AssemblyAI", text: "Writes calls down with names and numbers removed. Add one from Traces." },
  { id: "checks", name: "Your own checks", partner: "Daytona", text: "Runs your scoring code in a throwaway sandbox. Add one from Runs." },
  { id: "rented", name: "Large models", partner: "Hedra", text: "Answers until yours is approved, and shows how close yours comes. Compare from Runs." },
  { id: "hosting", name: "Hosting", partner: "Hedra", text: "Serves an approved model on a GPU you rent by the hour. Start it from Runs." },
] as const;
const LABEL = { ready: "Ready", "no key": "Not set up", "off in the sample": "Off in the sample" };

/** What each partner adds, and whether it can be used here. */
export function Partners() {
  const state = useQuery(api.workspace.partners);
  const hedra = useHedraKey();
  const label = (id: (typeof FEATURES)[number]["id"]) =>
    id === "calls" || id === "checks" ? state && LABEL[state[id]] : hedra && (hedra.key ? "Ready" : hedra.available ? "Needs your key" : "Not set up");
  return (
    <section className="tile p-6 sm:p-8">
      <h2 className="mb-4 font-display text-2xl font-semibold tracking-tight">Optional extras</h2>
      <ul className="divide-y divide-line">
        {FEATURES.map((f) => (
          <li key={f.id} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
            <div>
              <p className="font-medium">
                {f.name} <span className="font-normal text-ink-2">with {f.partner}</span>
              </p>
              <p className="text-ink-2">{f.text}</p>
            </div>
            {label(f.id) && <Badge className="shrink-0">{label(f.id)}</Badge>}
          </li>
        ))}
      </ul>
      <HedraKey />
    </section>
  );
}
