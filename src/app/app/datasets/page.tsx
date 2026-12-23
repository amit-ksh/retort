"use client";

import { useMutation, useQuery } from "convex/react";
import { Download } from "lucide-react";
import { useState } from "react";
import { Loading, PageTitle } from "@/components/app/shell";
import { NewRun } from "@/components/app/new-run";
import { Sources } from "@/components/app/sources";
import { Bottle } from "@/components/brand/landscape";
import { Button } from "@/components/ui/button";
import { Empty, ErrorNote } from "@/components/ui/feedback";
import { download, errorText, plural, timeLabel } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export default function DatasetsPage() {
  const overview = useQuery(api.workspace.overview);
  const datasets = useQuery(api.datasets.list);
  const build = useMutation(api.datasets.build);
  const exportJsonl = useMutation(api.datasets.exportJsonl);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!overview || !datasets) return <Loading />;

  const attempt = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = (id: Id<"datasets">, format: "sft" | "dpo") =>
    attempt(async () => {
      const file = await exportJsonl({ id, format });
      download(file.filename, file.content, "application/jsonl");
    });

  const waiting = overview.workflows.filter((w) => w.ready > 0);

  return (
    <>
      <PageTitle title="Bottle the lessons" scene="hero">
        A dataset is a frozen copy of reviewed traces. It never changes, so you can always show exactly what a model
        learned from.
      </PageTitle>
      <ErrorNote>{error}</ErrorNote>

      {waiting.length > 0 && (
        <section aria-labelledby="ready">
          <h2 id="ready" className="sr-only">
            Ready to bottle
          </h2>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {waiting.map((w) => (
              <li key={w._id} className="pix flex items-end justify-between gap-4 bg-jade-deep p-6 text-white">
                <div className="min-w-0">
                  <p className="font-display text-6xl leading-none font-semibold tracking-tight">{w.ready}</p>
                  <h3 className="mt-3 text-lg leading-tight font-semibold">{w.name}</h3>
                  <p>{w.ready === 1 ? "reviewed trace" : "reviewed traces"}</p>
                </div>
                <Button
                  className="bg-white text-deep hover:bg-[#d8f3e9]"
                  disabled={busy}
                  aria-label={`Build dataset for ${w.name}`}
                  onClick={() => attempt(() => build({ workflowId: w._id }))}
                >
                  Build dataset
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {datasets.length === 0 ? (
        <div className="mt-4">
          <Empty title="The shelf is empty" glyph="flask">
            {waiting.length ? "Build your first dataset above." : "Review some traces and they collect here."}
          </Empty>
        </div>
      ) : (
        <section aria-labelledby="shelf" className="mt-14">
          <h2 id="shelf" className="font-display text-4xl font-semibold tracking-tight">
            Your shelf
          </h2>
          <p className="mt-2 mb-5 text-ink-2">The place inside each bottle is drawn from its SHA-256 fingerprint.</p>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {datasets.map((d) => (
              <li key={d._id} className="tile flex flex-col">
                <div className="tex-deep relative flex justify-center pt-8">
                  <Bottle value={d.fingerprint} className="relative z-10 w-[208px]" />
                  <div className="absolute inset-x-0 bottom-0 h-3 bg-[#bf3a12]" aria-hidden />
                  <span className="absolute top-5 left-5 font-display text-3xl font-semibold tracking-tight text-white">
                    v{d.version}
                  </span>
                </div>
                <div className="flex flex-1 flex-col p-6">
                  <h3 className="text-xl font-semibold">{d.workflowName}</h3>
                  <p className="mt-1 text-ink-2">
                    {plural(d.examples, "example")}, {plural(d.corrections, "correction")}
                  </p>
                  <p className="mt-1 text-sm text-ink-3">
                    {d.createdBy}, {timeLabel(d.createdAt)}
                  </p>
                  <p className="payload mt-1 truncate text-ink-3" title={`SHA-256 ${d.fingerprint}`}>
                    {d.fingerprint.slice(0, 24)}
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <NewRun dataset={d} />
                    <Button size="sm" variant="soft" disabled={busy} onClick={() => save(d._id, "sft")}>
                      <Download aria-hidden /> SFT
                    </Button>
                    <Button size="sm" variant="soft" disabled={busy || !d.preferences} onClick={() => save(d._id, "dpo")}>
                      <Download aria-hidden /> DPO
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Sources />
    </>
  );
}
