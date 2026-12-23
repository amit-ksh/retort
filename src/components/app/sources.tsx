"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorNote } from "@/components/ui/feedback";
import { errorText, timeLabel } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";

/** Whose answers may teach. A model is blocked until an admin decides. */
export function Sources() {
  const sources = useQuery(api.sources.list);
  const decide = useMutation(api.sources.decide);
  const [error, setError] = useState("");
  if (!sources?.length) return null;
  return (
    <section aria-labelledby="sources" className="mt-14">
      <h2 id="sources" className="font-display text-4xl font-semibold tracking-tight">
        Whose answers may teach
      </h2>
      <p className="mt-2 mb-5 max-w-2xl text-ink-2">
        Answers your team writes always can. Many providers forbid training on what their models write, so check the terms before you
        clear one. Until then its answers stay out of every dataset.
      </p>
      <ul className="tile px-6 py-2">
        {sources.map((s) => (
          <li key={s._id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-line py-4 not-first:border-t">
            <div className="min-w-0 flex-1">
              <p className="payload break-words">{s.model}</p>
              <p className="text-sm text-ink-2">
                {s.decidedBy && s.decidedAt
                  ? `${s.mayTrain ? "Cleared" : "Blocked"} by ${s.decidedBy}, ${timeLabel(s.decidedAt)}`
                  : "Nobody has decided yet"}
              </p>
            </div>
            <Badge>{s.mayTrain ? "May train" : "Blocked"}</Badge>
            <Button
              size="sm"
              variant="soft"
              aria-label={`${s.mayTrain ? "Block" : "Clear"} ${s.model}`}
              onClick={() => decide({ id: s._id, mayTrain: !s.mayTrain }).catch((e) => setError(errorText(e)))}
            >
              {s.mayTrain ? "Block" : "Clear for training"}
            </Button>
          </li>
        ))}
      </ul>
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}
