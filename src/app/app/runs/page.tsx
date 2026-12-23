"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type ComponentProps } from "react";
import { Checks } from "@/components/app/checks";
import { Gates } from "@/components/app/gates";
import { Hosting } from "@/components/app/hosting";
import { Loading, PageTitle } from "@/components/app/shell";
import { TrainButton, Training } from "@/components/app/train";
import { Art } from "@/components/brand/scene";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Empty, ErrorNote } from "@/components/ui/feedback";
import { errorText, percent, plural } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";

// The one real run in the sample workspace (convex/seed.ts).
const REAL_RUN = "bank-questions-v1-sft-1";

type Run = FunctionReturnType<typeof api.runs.list>[number];

// Each result has its own weather.
function verdict(run: Run): { word: string; art: ComponentProps<typeof Art>["name"]; focus: [number, number] } {
  if (run.status === "promoted") return { word: "Promoted", art: "lake", focus: [0.12, 0.5] };
  if (run.status === "draft") return { word: "Ready to train", art: "still", focus: [0.5, 0.4] };
  if (run.status === "queued") return { word: "Waiting for a trainer", art: "still", focus: [0.5, 0.4] };
  if (run.status === "training") return { word: "Training", art: "still", focus: [0.5, 0.4] };
  if (run.status === "failed") return { word: "Training stopped", art: "rain", focus: [0.6, 0.3] };
  if (run.status === "retired") return { word: "Retired", art: "lake", focus: [0.75, 0.5] };
  return run.passes
    ? { word: "Passed every gate", art: "hero", focus: [0.8, 0.5] }
    : { word: "Blocked by a gate", art: "rain", focus: [0.6, 0.3] };
}

function Release({ run }: { run: Run }) {
  const promote = useMutation(api.runs.promote);
  const retire = useMutation(api.runs.retire);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const live = run.status === "promoted";
  if (!live && !(run.passes && (run.status === "evaluated" || run.status === "retired"))) return null;

  const confirm = async () => {
    try {
      await (live ? retire : promote)({ id: run._id });
      setOpen(false);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant={live ? "soft" : "primary"}>
          {live ? "Retire" : "Promote"}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={live ? `Retire ${run.name}?` : `Promote ${run.name}?`}
        description={
          live
            ? `${run.workflowName} goes back to ${run.rentedModel} as its approved model. You can promote this run again later.`
            : `It becomes the approved model for ${run.workflowName}, and any run it replaces is retired. The audit log records this under your name.`
        }
      >
        <ErrorNote>{error}</ErrorNote>
        <Button className="mt-1" onClick={confirm}>
          {live ? "Retire run" : "Promote run"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export default function RunsPage() {
  const runs = useQuery(api.runs.list);
  const overview = useQuery(api.workspace.overview);
  if (!runs) return <Loading />;
  return (
    <>
      <PageTitle title="Prove it beats the rental" scene="lake">
        Train on your own GPU, so the finished model stays with you. A run that misses one gate cannot be promoted, by anyone.
      </PageTitle>
      {runs.length === 0 ? (
        <Empty title="No runs yet" glyph="gate">Build a dataset, then plan a run from it.</Empty>
      ) : (
        <ul className="space-y-4">
          {runs.map((r) => (
            <li key={r._id} className="tile grid [--p:6px] lg:grid-cols-[260px_minmax(0,1fr)]">
              <div className="relative isolate flex min-h-44 items-end bg-deep p-6 text-white">
                <Art name={verdict(r).art} focus={verdict(r).focus} className="absolute inset-0 -z-10 size-full" />
                <div className="absolute inset-0 -z-10 bg-linear-to-t from-deep via-deep/40 to-transparent" />
                <p className="font-display text-3xl leading-[1.05] font-semibold tracking-tight">{verdict(r).word}</p>
              </div>
              <div className="min-w-0 p-6 sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="font-display text-3xl font-semibold tracking-tight break-words">{r.name}</h2>
                    <p className="mt-1 max-w-xl text-ink-2">
                      {r.baseModel}, {r.method.toUpperCase()} on {plural(r.examples, "example")} from {r.workflowName} v
                      {r.datasetVersion}. {r.status === "promoted" ? "Replaced" : "Would replace"} {r.rentedModel}.
                    </p>
                  </div>
                  {r.status === "draft" || r.status === "failed" ? <TrainButton run={r} /> : <Release run={r} />}
                </div>
                <div className="mt-7">
                {r.gates.length ? (
                  <>
                    <Gates gates={r.gates} />
                    {r.result && (
                      <p className="mt-5 text-ink-2">
                        Tested on {plural(r.result.tests, "question")} it never saw. Before training, {r.baseModel} scored{" "}
                        {percent(r.result.untrained, 1)}. The weights are {r.shared ? "in Retort and on your trainer" : "on your trainer"} at{" "}
                        <span className="payload break-all">{r.result.weights}</span>.
                      </p>
                    )}
                    {overview?.workspace.isSample && r.name === REAL_RUN && (
                      <p className="pix mt-5 bg-sunken p-5">
                        <strong className="font-semibold">This run is real.</strong> It trained on a laptop on December 23,
                        2026, on questions from{" "}
                        <a
                          className="underline underline-offset-4"
                          href="https://huggingface.co/datasets/PolyAI/banking77"
                        >
                          Banking77
                        </a>{" "}
                        (PolyAI, CC BY 4.0). “Rented” here is the same small model before training, not a large one. The
                        other runs in this sample are invented.
                      </p>
                    )}
                    <Checks run={r} />
                    <Hosting run={r} />
                  </>
                ) : r.status === "queued" || r.status === "training" ? (
                  <Training run={r} />
                ) : r.status === "failed" ? (
                  <p className="payload pix bg-sunken p-5 break-words">{r.job?.error}</p>
                ) : (
                  <div>
                    <p className="mb-2 text-sm text-ink-2">
                      Press Train, or train somewhere else and post the scores with a trainer key.
                    </p>
                    <pre className="payload overflow-x-auto pix bg-sunken p-5" tabIndex={0}>
                      {`POST ${process.env.NEXT_PUBLIC_CONVEX_SITE_URL}/v1/evaluations
Authorization: Bearer rt_…

{
  "run": "${r.name}",
  "gates": [
    { "name": "Accuracy", "rented": 0.91, "owned": 0.94, "minimum": 0.91 }
  ]
}`}
                    </pre>
                  </div>
                )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
