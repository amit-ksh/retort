"use client";

import { useQuery } from "convex/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "../../../convex/_generated/api";

const FEATURES = [
  { id: "calls", name: "Phone calls", partner: "AssemblyAI", text: "Writes calls down with names and numbers removed. Add one from Traces." },
  { id: "checks", name: "Your own checks", partner: "Daytona", text: "Runs your scoring code in a throwaway sandbox. Add one from Runs." },
  { id: "rented", name: "Large models", partner: "Hedra", text: "Answers until yours is approved, and shows how close yours comes." },
  { id: "hosting", name: "Hosting", partner: "Hedra", text: "Serves an approved model on a GPU you rent by the hour." },
] as const;
const LABEL = { ready: "Ready", "coming soon": "Coming soon", "no key": "Not set up", "off in the sample": "Off in the sample" };

/** A feature that is on its way: its button, switched off. */
export function ComingSoon({ children }: { children: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button size="sm" variant="soft" disabled>
        {children}
      </Button>
      <Badge>Coming soon</Badge>
    </span>
  );
}

/** What each partner adds, and whether it can be used here. */
export function Partners() {
  const state = useQuery(api.workspace.partners);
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
            {state && <Badge>{LABEL[state[f.id]]}</Badge>}
          </li>
        ))}
      </ul>
    </section>
  );
}
