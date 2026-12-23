"use client";

import { useQuery } from "convex/react";
import { Loading, PageTitle } from "@/components/app/shell";
import { Glyph, type GlyphName } from "@/components/brand/glyph";
import { Empty } from "@/components/ui/feedback";
import { cn, count } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";

const ACTIONS: Record<string, [label: string, glyph: GlyphName, tone?: string]> = {
  "trace.accepted": ["Accepted a trace", "rain"],
  "trace.corrected": ["Corrected a trace", "rain"],
  "trace.discarded": ["Discarded a trace", "rain"],
  "trace.override": ["Sent an override", "people"],
  "trace.error": ["Attached an error", "alert"],
  "dataset.build": ["Built a dataset", "flask"],
  "dataset.export": ["Exported a dataset", "layers", "bg-ember text-deep"],
  "source.clear": ["Cleared for training", "shield", "bg-jade-deep text-white"],
  "source.block": ["Blocked from training", "shield", "bg-ember text-deep"],
  "run.train": ["Asked to train", "chip"],
  "run.start": ["Started training", "chip", "bg-ember text-deep"],
  "run.cancel": ["Cancelled training", "chip"],
  "run.fail": ["Training stopped", "alert"],
  "run.create": ["Planned a run", "chip"],
  "run.evaluate": ["Reported scores", "record"],
  "run.promote": ["Promoted a run", "gate", "bg-jade-deep text-white"],
  "run.retire": ["Retired a run", "cloud"],
  "workspace.create": ["Created the workspace", "people", "bg-jade-deep text-white"],
  "key.create": ["Created a key", "key", "bg-ember text-deep"],
  "key.revoke": ["Revoked a key", "key", "bg-ember text-deep"],
};

const day = new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric" });
const time = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" });

// An app can send hundreds of answers in a row. Those share one line.
function group(events: Doc<"auditEvents">[]) {
  const groups: Doc<"auditEvents">[][] = [];
  for (const e of events) {
    const last = groups.at(-1);
    if (last && last[0].action === e.action && last[0].actor === e.actor) last.push(e);
    else groups.push([e]);
  }
  return groups;
}

export default function AuditPage() {
  const events = useQuery(api.workspace.auditLog);
  const overview = useQuery(api.workspace.overview);
  if (!events) return <Loading />;
  const days = Map.groupBy(events, (e) => day.format(e.at));
  return (
    <>
      <PageTitle title="Who did what" scene="lake">
        Newest first. The app can add rows here, and cannot edit or delete them.
        {overview?.workspace.resets && " This public sample starts over every night."}
      </PageTitle>
      {events.length === 0 ? (
        <Empty title="Nothing recorded yet" glyph="record" />
      ) : (
        <div className="mt-32 space-y-10">
          {[...days].map(([label, rows]) => (
            <section key={label} aria-label={label} className="grid gap-x-8 gap-y-4 lg:grid-cols-[180px_minmax(0,1fr)]">
              <h2 className="font-display text-2xl leading-tight font-semibold tracking-tight lg:sticky lg:top-6 lg:self-start">
                {label}
              </h2>
              <ul className="tile px-5 py-2">
                {group(rows).map((same) => {
                  const e = same[0];
                  const [what, glyph, tone] = ACTIONS[e.action] ?? [e.action, "record"];
                  return (
                    <li key={e._id} className="flex items-center gap-4 border-line py-3.5 not-first:border-t">
                      <span className={cn("pix grid size-11 shrink-0 place-items-center [--p:2px]", tone ?? "bg-sunken text-ink")}>
                        <Glyph name={glyph} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">
                          {what}{" "}
                          <span className="payload font-normal break-words text-ink-2">
                            {same.length > 1 ? `${same.at(-1)!.target} to ${e.target}, ${count(same.length)} in all` : e.target}
                          </span>
                        </p>
                        <p className="text-sm text-ink-2">{e.actor}</p>
                      </div>
                      <time dateTime={new Date(e.at).toISOString()} className="shrink-0 text-sm text-ink-2 tabular-nums">
                        {time.format(e.at)}
                      </time>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
