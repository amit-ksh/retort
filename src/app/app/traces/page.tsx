"use client";

import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Check, CircleAlert, CircleHelp, PencilLine, ShieldCheck, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AddCall, CallProgress } from "@/components/app/calls";
import { Loading, PageTitle } from "@/components/app/shell";
import { Dissolve } from "@/components/brand/dissolve";
import { Glyph } from "@/components/brand/glyph";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, ErrorNote } from "@/components/ui/feedback";
import { Select } from "@/components/ui/field";
import { cn, errorText, plural } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type Trace = FunctionReturnType<typeof api.traces.list>["page"][number];
type Status = Trace["status"];

const STATUSES: { value: Status; label: string }[] = [
  { value: "pending", label: "To review" },
  { value: "corrected", label: "Corrected" },
  { value: "accepted", label: "Accepted" },
  { value: "discarded", label: "Discarded" },
];

const SIGNALS = {
  error: { label: "Error", Icon: CircleAlert, tone: "critical" },
  override: { label: "Overridden", Icon: PencilLine, tone: "neutral" },
  low_confidence: { label: "Unsure", Icon: CircleHelp, tone: "neutral" },
} as const;

// What convex/calls.ts records when a call arrives with no answer yet.
const NO_MODEL = "no model";

function Signal({ trace }: { trace: Trace }) {
  if (trace.signal === "none") return null;
  const { label, Icon, tone } = SIGNALS[trace.signal];
  return (
    <Badge tone={tone}>
      <Icon aria-hidden /> {label}
    </Badge>
  );
}

function Detail({ trace, onDone }: { trace: Trace; onDone: (verdict: "accepted" | "corrected" | "discarded") => void }) {
  const review = useMutation(api.traces.review);
  const [text, setText] = useState(trace.correction ?? trace.output);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const locked = trace.datasetId !== undefined;
  const changed = text.trim() !== trace.output.trim() && text.trim() !== "";

  const submit = async (verdict: "accepted" | "corrected" | "discarded") => {
    if (busy || locked) return;
    setBusy(true);
    setError("");
    try {
      await review({ id: trace._id, verdict, correction: verdict === "corrected" ? text : undefined });
      onDone(verdict);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const latest = useRef(submit);
  useEffect(() => {
    latest.current = submit;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, [role=dialog]")) return;
      if (e.key === "a" && trace.output) void latest.current("accepted");
      if (e.key === "x") void latest.current("discarded");
      if (e.key === "e") {
        e.preventDefault();
        editor.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [trace.output]);

  return (
    <article className="tile [--p:6px]" aria-label="Selected trace">
      <header className="flex flex-wrap items-center gap-2 px-6 pt-6 sm:px-8 sm:pt-7">
        <Signal trace={trace} />
        {trace.redactions > 0 && (
          <Badge>
            <ShieldCheck aria-hidden /> {plural(trace.redactions, "identifier")} removed
          </Badge>
        )}
        <h2 className="payload ml-auto text-ink-3">{trace.externalId}</h2>
      </header>
      <p
        className={cn(
          "px-6 pt-5 whitespace-pre-wrap sm:px-8",
          // A whole phone call at headline size would push the answer off the screen.
          trace.input.length > 400
            ? "max-h-[50dvh] max-w-[72ch] overflow-y-auto text-lg leading-relaxed"
            : "max-w-[34ch] font-display text-[clamp(1.625rem,2.5vw,2.25rem)] leading-[1.18] font-semibold tracking-tight",
        )}
        tabIndex={trace.input.length > 400 ? 0 : undefined}
      >
        {trace.input}
      </p>
      {trace.signalDetail && trace.signal !== "none" && (
        <p className={cn("px-6 pt-3 sm:px-8", trace.signal === "error" ? "text-critical" : "text-ink-2")}>
          {trace.signalDetail}
        </p>
      )}

      <div className="mt-9 grid xl:grid-cols-2">
        <section className="bg-rented-wash pb-7">
          <div className="tex-ember mb-6 h-3" aria-hidden />
          <div className="px-6 sm:px-8">
          <h3 className="flex flex-wrap items-center gap-x-2 font-semibold text-rented-ink">
            <Glyph name="cloud" /> {trace.model === NO_MODEL ? "No model has answered yet" : "The rented model said"}
          </h3>
          <p className="mt-3 text-xl leading-relaxed break-words whitespace-pre-wrap">
            {trace.output || (
              <span className="text-ink-2">
                {trace.model === NO_MODEL
                  ? "This came from a phone call. Write the answer you want your model to give."
                  : "Nothing. The response was empty."}
              </span>
            )}
          </p>
          {trace.model !== NO_MODEL && (
            <p className="mt-4 text-sm text-ink-2">
              {trace.model}, {trace.latencyMs} ms
            </p>
          )}
          </div>
        </section>
        <section className="flex flex-col bg-owned-wash pb-5">
          <div className="tex-jade mb-6 h-3" aria-hidden />
          <div className="flex flex-1 flex-col px-6 sm:px-8">
          <label htmlFor="correction" className="flex items-center gap-2 font-semibold text-owned-ink">
            <Glyph name="rain" /> It should have said
          </label>
          <textarea
            id="correction"
            ref={editor}
            value={text}
            rows={5}
            disabled={locked}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && changed) void submit("corrected");
              if (e.key === "Escape") e.currentTarget.blur();
            }}
            className="mt-2 -ml-3 min-h-40 w-[calc(100%+1.5rem)] flex-1 resize-none border-2 border-transparent bg-transparent px-3 py-1 text-xl leading-relaxed hover:border-owned focus-visible:bg-surface focus-visible:outline-offset-0"
          />
          </div>
        </section>
      </div>

      <footer className="flex flex-wrap items-center gap-3 px-6 py-5 sm:px-8">
        {locked ? (
          <p className="text-ink-2">This trace is in a dataset, so its review is final.</p>
        ) : (
          <>
            {changed ? (
              <Button disabled={busy} onClick={() => submit("corrected")}>
                <PencilLine aria-hidden /> Save correction
              </Button>
            ) : (
              <Button disabled={busy || !trace.output} onClick={() => submit("accepted")}>
                <Check aria-hidden /> Accept answer
              </Button>
            )}
            <Button variant="danger" disabled={busy} onClick={() => submit("discarded")}>
              <Trash2 aria-hidden /> Discard
            </Button>
            <p className="hidden text-sm text-ink-3 xl:ml-auto xl:block">A accepts, E edits, X discards, J and K move</p>
          </>
        )}
        <div className="w-full empty:hidden">
          <ErrorNote>{error}</ErrorNote>
        </div>
      </footer>
    </article>
  );
}

type Workflow = FunctionReturnType<typeof api.workspace.overview>["workflows"][number];

/** One square for every answer in play: ember still waits, jade is ready to teach. */
function Queue({ workflows }: { workflows: Workflow[] }) {
  const sum = (key: "pending" | "ready") => workflows.reduce((n, w) => n + w[key], 0);
  const [pending, ready] = [sum("pending"), sum("ready")];
  const shown = Math.min(1, 60 / Math.max(1, pending + ready));
  const squares = (n: number, tone: string) =>
    Array.from({ length: Math.ceil(n * shown) }, (_, i) => <i key={tone + i} className={`size-4 ${tone}`} />);
  return (
    <div className="pix w-full bg-deep/85 px-6 py-5 sm:w-auto">
      <p className="text-lg">
        <strong className="font-display text-3xl font-semibold tracking-tight">{pending}</strong> to review,{" "}
        <strong className="font-display text-3xl font-semibold tracking-tight">{ready}</strong> ready to teach
      </p>
      <div className="mt-3 flex max-w-80 flex-wrap gap-1" aria-hidden>
        {squares(ready, "bg-mint")}
        {squares(pending, "bg-ember")}
      </div>
    </div>
  );
}

export default function TracesPage() {
  const router = useRouter();
  const params = useSearchParams();
  const overview = useQuery(api.workspace.overview);
  const [status, setStatus] = useState<Status>("pending");
  const [selected, setSelected] = useState<Id<"traces"> | null>(null);
  const [floods, setFloods] = useState(0);

  // Only trust a workflow id from the URL once it matches one we can see.
  const wanted = params.get("workflow");
  const workflowId = overview?.workflows.find((w) => w._id === wanted)?._id;
  const { results, status: paging, loadMore } = usePaginatedQuery(
    api.traces.list,
    overview ? { status, workflowId } : "skip",
    { initialNumItems: 25 },
  );

  const index = Math.max(0, results.findIndex((t) => t._id === selected));
  const trace = results[index];
  const names = new Map(overview?.workflows.map((w) => [w._id, w.name]));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      const step = { j: 1, k: -1 }[e.key];
      const next = step && results[index + step];
      if (next) setSelected(next._id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [results, index]);

  if (!overview) return <Loading />;

  return (
    <>
      <PageTitle title="Fix the answers" scene="rain" aside={<Queue workflows={overview.workflows} />}>
        Accept what is right and rewrite what is wrong. Each fix is a drop in your lake.
      </PageTitle>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="pix flex flex-wrap gap-1 bg-sunken p-1.5 [--p:3px]" role="group" aria-label="Review status">
          {STATUSES.map((s) => (
            <button
              key={s.value}
              type="button"
              aria-pressed={status === s.value}
              onClick={() => {
                setStatus(s.value);
                setSelected(null);
              }}
              className="pix h-9 px-2 text-sm font-medium text-ink-2 [--p:2px] hover:text-ink aria-pressed:bg-ink aria-pressed:text-paper sm:px-4"
            >
              {s.label}
            </button>
          ))}
        </div>
        <Select
          aria-label="Workflow"
          className="w-52"
          value={workflowId ?? ""}
          onChange={(e) => {
            setSelected(null);
            router.replace(e.target.value ? `/app/traces?workflow=${e.target.value}` : "/app/traces");
          }}
        >
          <option value="">All workflows</option>
          {overview.workflows.map((w) => (
            <option key={w._id} value={w._id}>
              {w.name}
            </option>
          ))}
        </Select>
        <AddCall workflows={overview.workflows} />
      </div>
      <CallProgress />

      {paging === "LoadingFirstPage" ? (
        <Loading />
      ) : !trace ? (
        <Empty glyph="rain" title={status === "pending" ? "All caught up" : "Nothing here yet"}>
          {status === "pending"
            ? "New traces land here as your app sends them."
            : "Traces appear here once someone reviews them."}
        </Empty>
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
          <div>
            <ul className="tile max-h-72 overflow-y-auto p-2 xl:max-h-[calc(100dvh-15rem)]">
              <AnimatePresence initial={false} mode="popLayout">
                {results.map((t) => (
                  <motion.li
                    key={t._id}
                    layout="position"
                    exit={{ opacity: 0, x: 48 }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <button
                      type="button"
                      aria-current={t === trace}
                      onClick={() => setSelected(t._id)}
                      className="pix block w-full px-4 py-3 text-left [--p:3px] hover:bg-sunken aria-[current=true]:bg-jade-deep aria-[current=true]:text-white aria-[current=true]:[&_.meta]:text-white"
                    >
                      <span className="line-clamp-2">{t.input}</span>
                      <span className="meta mt-1 flex items-center gap-2 text-sm text-ink-2">
                        {names.get(t.workflowId)}
                        {t.signal !== "none" && <span className="ml-auto">{SIGNALS[t.signal].label}</span>}
                      </span>
                    </button>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            {paging === "CanLoadMore" && (
              <Button variant="outline" size="sm" className="mt-3" onClick={() => loadMore(25)}>
                Load more
              </Button>
            )}
          </div>
          <div className="relative">
            <Detail
              key={trace._id}
              trace={trace}
              onDone={(verdict) => {
                if (verdict !== "discarded") setFloods((n) => n + 1);
                setSelected((results[index + 1] ?? results[index - 1])?._id ?? null);
              }}
            />
            <Dissolve run={floods} />
          </div>
        </div>
      )}
    </>
  );
}
