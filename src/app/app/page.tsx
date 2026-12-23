"use client";

import { useQuery } from "convex/react";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Backdrop, Loading } from "@/components/app/shell";
import { UsageChart } from "@/components/app/usage-chart";
import { Glyph } from "@/components/brand/glyph";
import { Landscape } from "@/components/brand/landscape";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/feedback";
import { count, percent, plural, share } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";

function NextJob({ pending, ready, promotable }: { pending: number; ready: number; promotable: number }) {
  const job = pending
    ? { n: pending, text: pending === 1 ? "answer needs a second look" : "answers need a second look", href: "/app/traces", action: "Start reviewing", glyph: "rain" as const }
    : ready
      ? { n: ready, text: ready === 1 ? "reviewed trace is ready to bottle" : "reviewed traces are ready to bottle", href: "/app/datasets", action: "Build a dataset", glyph: "flask" as const }
      : promotable
        ? { n: promotable, text: promotable === 1 ? "run passed every gate" : "runs passed every gate", href: "/app/runs", action: "See the scores", glyph: "gate" as const }
        : null;
  if (!job) {
    return (
      <div className="pix w-full bg-jade-deep p-7 text-white [--p:6px] sm:w-80">
        <Glyph name="gate" className="size-11" />
        <p className="mt-8 font-display text-3xl leading-tight font-semibold tracking-tight">Nothing is waiting for you</p>
      </div>
    );
  }
  return (
    <Link href={job.href} className="group pix relative w-full bg-ember p-7 text-deep [--p:6px] sm:w-80">
      <Glyph
        name={job.glyph}
        className="absolute top-6 right-6 size-22 transition-transform duration-300 ease-[steps(4)] group-hover:translate-y-2"
      />
      <p className="font-display text-8xl leading-[0.85] font-semibold tracking-[-0.05em]">{job.n}</p>
      <p className="mt-5 font-display text-2xl leading-tight font-semibold tracking-tight">{job.text}</p>
      <span className="pix mt-6 inline-flex h-12 items-center gap-2 bg-deep px-5 font-medium text-white [--p:3px] group-hover:bg-deep-2">
        {job.action} <ArrowRight className="size-4" aria-hidden />
      </span>
    </Link>
  );
}

export default function OverviewPage() {
  const data = useQuery(api.workspace.overview);
  const runs = useQuery(api.runs.list);
  if (!data || !runs) return <Loading />;

  if (data.workflows.length === 0) {
    return (
      <div className="pt-10">
        <Empty title="The lake is empty" glyph="cloud">
          Send your first trace and it starts to fill.
          <div className="mt-6">
            <Button asChild>
              <Link href="/app/connect">Connect your app</Link>
            </Button>
          </div>
        </Empty>
      </div>
    );
  }

  const total = (key: "owned" | "rented" | "pending" | "ready") => data.workflows.reduce((n, w) => n + w[key], 0);
  const week = data.days.slice(-7).reduce((a, d) => ({ owned: a.owned + d.owned, rented: a.rented + d.rented }), {
    owned: 0,
    rented: 0,
  });
  const level = share(week.owned, week.rented);
  const workflows = data.workflows.toSorted((a, b) => b.owned + b.rented - a.owned - a.rented);

  return (
    <>
      {/* The waterline is the number: 34% owned fills 34% of the scene. */}
      <Backdrop name="clouds" level={level} className="h-[640px] sm:h-[600px]" />
      <div className="scope-dark flex min-h-[520px] flex-col justify-between gap-8 pt-10 pb-10 text-white sm:flex-row sm:items-end">
        <div className="rise self-start">
          <h1 className="font-display text-2xl font-semibold">You own</h1>
          <p className="font-display text-[clamp(7rem,17vw,15rem)] leading-[0.82] font-semibold tracking-[-0.06em]">
            {percent(level)}
          </p>
          <p className="mt-6 max-w-xs text-xl leading-snug">of last week’s answers. The rest came from the cloud.</p>
        </div>
        <NextJob
          pending={total("pending")}
          ready={total("ready")}
          promotable={runs.filter((r) => r.status === "evaluated" && r.passes).length}
        />
      </div>

      <section className="scope-dark pix tex-deep relative p-6 text-ink [--p:6px] sm:p-8">
        <UsageChart days={data.days} />
      </section>

      <h2 className="mt-14 mb-5 font-display text-4xl font-semibold tracking-tight">Every workflow has its own lake</h2>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {workflows.map((w) => {
          const owned = share(w.owned, w.rented);
          return (
            <li key={w._id} className="tile flex flex-col">
              <div className="relative text-white">
                <Landscape value={w.name} level={owned} className="aspect-2/1 w-full" />
                <span className="absolute bottom-0 left-0 bg-deep px-3 pt-1.5 pb-1 font-display text-3xl leading-none font-semibold tracking-tight">
                  {percent(owned)} <span className="font-sans text-sm font-medium tracking-normal">owned</span>
                </span>
              </div>
              <div className="flex flex-1 flex-col p-5">
                <h3 className="text-xl leading-tight font-semibold">{w.name}</h3>
                <p className="mt-1 text-ink-2">{w.ownedModel ? `Yours: ${w.ownedModel}` : `Rented: ${w.rentedModel}`}</p>
                <p className="mt-1 mb-5 text-sm text-ink-3">{count(w.owned + w.rented)} requests in 30 days</p>
                {(w.pending > 0 || w.ready > 0) && (
                  <Button asChild size="sm" variant="soft" className="mt-auto self-start">
                    {w.pending ? (
                      <Link href={`/app/traces?workflow=${w._id}`}>Review {plural(w.pending, "answer")}</Link>
                    ) : (
                      <Link href="/app/datasets">Bottle {plural(w.ready, "trace")}</Link>
                    )}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
