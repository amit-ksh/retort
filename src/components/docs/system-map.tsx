"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { useState } from "react";
import { Glyph, type GlyphName } from "@/components/brand/glyph";
import { Scene } from "@/components/brand/scene";
import type { Built } from "@/components/docs/doc";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Coordinates are in a 1240 by 700 space. The water starts at 510.
const W = 1240;
const H = 700;
const WATER = 510;
const NODE = { w: 190, h: 92 };

type Node = { x: number; y: number; glyph: GlyphName; title: string; note: string; built: Built };
const NODES = {
  app: { x: 40, y: 48, glyph: "home", title: "Your app", note: "Any language", built: true },
  rented: { x: 270, y: 48, glyph: "cloud", title: "Rented model", note: "Hedra chat API", built: "untried" },
  calls: { x: 510, y: 48, glyph: "phone", title: "Phone calls", note: "AssemblyAI", built: true },
  sentry: { x: 750, y: 48, glyph: "alert", title: "Errors", note: "Sentry", built: true },
  gateway: { x: 40, y: 244, glyph: "link", title: "Gateway", note: "Picks the model", built: "untried" },
  ingest: { x: 290, y: 244, glyph: "shield", title: "Ingest", note: "Convex HTTP", built: true },
  review: { x: 530, y: 244, glyph: "rain", title: "Review", note: "Your people", built: true },
  datasets: { x: 770, y: 244, glyph: "layers", title: "Datasets", note: "Frozen copies", built: true },
  runner: { x: 1010, y: 244, glyph: "record", title: "Job queue", note: "Convex", built: true },
  owned: { x: 40, y: 566, glyph: "flask", title: "Your model", note: "Hedra sandbox", built: "untried" },
  gates: { x: 530, y: 566, glyph: "gate", title: "Gates", note: "Convex", built: true },
  graders: { x: 770, y: 566, glyph: "people", title: "Scoring", note: "Trainer, Daytona", built: true },
  training: { x: 1010, y: 566, glyph: "chip", title: "Trainer", note: "Your GPU", built: true },
} satisfies Record<string, Node>;
type NodeId = keyof typeof NODES;

const EDGES = {
  "app-ingest": "M230 92H250V204H385V244",
  "app-gateway": "M110 140V244",
  "gateway-rented": "M190 244V178H345V140",
  "gateway-owned": "M135 336V566",
  "gateway-ingest": "M230 290H290",
  "calls-ingest": "M605 140V184H430V244",
  "sentry-ingest": "M845 140V184H430V244",
  "ingest-review": "M480 290H530",
  "review-datasets": "M720 290H770",
  "datasets-runner": "M960 290H1010",
  "runner-training": "M1105 336V566",
  "training-graders": "M1010 612H960",
  "graders-gates": "M770 612H720",
  "gates-owned": "M530 612H230",
} as const;
type EdgeId = keyof typeof EDGES;

type Step = { edge: EdgeId; title: string; text: string; built: Built; broken?: boolean };
const FLOWS: { name: string; steps: Step[] }[] = [
  {
    name: "Capture an answer",
    steps: [
      { edge: "app-ingest", built: true, title: "Your app posts the answer", text: "It calls its model first and reports afterwards. If Retort is down, your customers never notice." },
      { edge: "sentry-ingest", built: true, title: "Errors attach to answers", text: "A signed Sentry alert finds the exact answer that broke something and moves it up the queue." },
      { edge: "calls-ingest", built: true, title: "Phone calls count too", text: "AssemblyAI writes the call down without names or numbers. Then the recording is deleted." },
      { edge: "ingest-review", built: true, title: "A person gets a second look", text: "Emails, phone numbers, cards and SSNs are gone before anything is stored." },
    ],
  },
  {
    name: "Teach a model",
    steps: [
      { edge: "review-datasets", built: true, title: "Reviewed answers are bottled", text: "Copies, not links. A SHA-256 fingerprint proves nothing changed later." },
      { edge: "datasets-runner", built: true, title: "Someone presses Train", text: "The run waits in a queue. Only models cleared for training have answers in it." },
      { edge: "runner-training", built: true, title: "Your GPU picks it up", text: "The trainer asks for work, so it can sit behind your firewall. If it goes quiet, another one takes over." },
      { edge: "training-graders", built: true, title: "Both models sit the same exam", text: "One question in five was held back from training. Your own Python checks can run too, in Daytona." },
      { edge: "graders-gates", built: true, title: "Scores meet the gates", text: "Retort sets the bar, not the trainer: your target, or the rented model’s score if that is higher." },
      { edge: "gates-owned", built: "untried", title: "The model goes to work", text: "An admin promotes it. Below any gate, there is no promotion to give." },
    ],
  },
  {
    name: "Answer a customer",
    steps: [
      { edge: "app-gateway", built: "untried", title: "A request arrives", text: "The gateway is optional. Your app can also keep calling models directly." },
      { edge: "gateway-owned", built: "untried", title: "Your model answers", text: "The gateway looks up the approved model and calls it with a deadline." },
      { edge: "gateway-ingest", built: "untried", title: "The answer becomes a trace", text: "Recorded in the background, after your customer already has the reply." },
    ],
  },
  {
    name: "Lose the model",
    steps: [
      { edge: "app-gateway", built: "untried", title: "A request arrives", text: "Same path as always. Your app does not know anything is wrong." },
      { edge: "gateway-owned", built: "untried", broken: true, title: "Your model does not reply", text: "It fails, or the deadline passes." },
      { edge: "gateway-rented", built: "untried", title: "The cloud steps in", text: "The gateway sends the same request to the rented model. Your customer gets an answer." },
    ],
  },
];

const ends = (edge: EdgeId) => edge.split("-") as [NodeId, NodeId];
const at = (n: number, of: number) => `${(n / of) * 100}%`;

export function SystemMap() {
  const [flow, setFlow] = useState(0);
  const [index, setIndex] = useState(0);
  const { steps } = FLOWS[flow];
  const step = steps[index];
  const lit = new Set<string>(ends(step.edge));

  return (
    <div>
      <div className="pix mb-4 flex flex-wrap gap-1 bg-sunken p-1.5 [--p:3px] sm:inline-flex" role="group" aria-label="Choose a story">
        {FLOWS.map((f, i) => (
          <button
            key={f.name}
            type="button"
            aria-pressed={i === flow}
            onClick={() => {
              setFlow(i);
              setIndex(0);
            }}
            className="pix h-11 px-4 font-medium text-ink-2 [--p:2px] hover:text-ink aria-pressed:bg-ink aria-pressed:text-paper max-sm:flex-auto max-sm:px-3"
          >
            {f.name}
          </button>
        ))}
      </div>

      {/* Wide screens: the map itself. */}
      <div className="scope-dark pix relative isolate hidden bg-deep text-white [--p:8px] lg:block" style={{ aspectRatio: `${W} / ${H}` }}>
        <Scene name="clouds" level={1 - WATER / H} className="-z-20" />
        <div className="absolute inset-0 -z-10 bg-deep/15" />
        <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full" fill="none" aria-hidden>
          {(Object.keys(EDGES) as EdgeId[]).map((id) => (
            <g key={id}>
              <path d={EDGES[id]} stroke="#071a1f" strokeWidth={12} />
              <path d={EDGES[id]} stroke="#fff" strokeOpacity={0.7} strokeWidth={4} strokeDasharray="4 8" />
            </g>
          ))}
          <path d={EDGES[step.edge]} stroke={step.broken ? "#ff5c1c" : "#fff"} strokeWidth={8} />
          {!step.broken &&
            [0, 0.5, 1].map((delay) => (
              <rect key={step.edge + delay} x={-8} y={-8} width={16} height={16} fill="#ff5c1c" stroke="#fff" strokeWidth={4} className="motion-reduce:hidden">
                <animateMotion path={EDGES[step.edge]} dur="1.5s" begin={`${delay}s`} repeatCount="indefinite" />
              </rect>
            ))}
        </svg>
        {(Object.entries(NODES) as [NodeId, Node][]).map(([id, n]) => {
          const on = lit.has(id);
          const down = on && step.broken && id === "owned";
          return (
            <div
              key={id}
              className={cn(
                "pix absolute flex flex-col justify-center px-4 transition-colors duration-200 [--p:4px]",
                down ? "bg-ember text-deep" : on ? "bg-white text-deep" : n.built === true ? "bg-jade-deep text-white" : "bg-deep-2 text-white",
              )}
              style={{ left: at(n.x, W), top: at(n.y, H), width: at(NODE.w, W), height: at(NODE.h, H) }}
            >
              <span className="flex items-center gap-2.5 text-[clamp(0.9375rem,1.35vw,1.125rem)] leading-tight font-semibold">
                <Glyph name={n.glyph} className="size-[clamp(18px,1.8vw,22px)]" /> {n.title}
              </span>
              <span className="mt-1.5 text-[clamp(0.8125rem,1.1vw,0.9375rem)] leading-tight">{down ? "Not responding" : n.note}</span>
            </div>
          );
        })}
        <div className="absolute" style={{ left: at(290, W), top: at(362, H), width: at(670, W), height: at(178, H) }}>
          <div key={step.edge + flow} className="rise pix flex h-full items-center gap-6 bg-white pr-5 pl-7 text-deep [--p:5px]">
            <div className="min-w-0 flex-1" aria-live="polite">
              <h3 className="font-display text-[clamp(1.375rem,2.2vw,1.875rem)] leading-tight font-semibold tracking-tight">{step.title}</h3>
              <p className="mt-1.5 text-[clamp(0.9375rem,1.3vw,1.0625rem)] leading-snug">{step.text}</p>
              <p className="mt-2 text-sm font-medium text-[#3d5157]">
                Step {index + 1} of {steps.length}. {step.built === true ? "Built." : "Coming soon."}
              </p>
            </div>
          </div>
          <div className="absolute right-5 bottom-4 flex gap-2">
            <Button size="icon" className="bg-[#e8edea] text-deep shadow-none hover:bg-[#dde4e1]" aria-label="Previous step" disabled={index === 0} onClick={() => setIndex(index - 1)}>
              <ArrowLeft aria-hidden />
            </Button>
            <Button size="icon" aria-label="Next step" disabled={index === steps.length - 1} onClick={() => setIndex(index + 1)}>
              <ArrowRight aria-hidden />
            </Button>
          </div>
        </div>
      </div>
      <p className="mt-4 hidden flex-wrap gap-x-6 gap-y-2 text-ink-2 lg:flex">
        <span className="flex items-center gap-2"><i className="size-4 bg-jade-deep" /> Built and tested</span>
        <span className="flex items-center gap-2"><i className="size-4 bg-deep-2 dark:outline-1 dark:outline-line-strong" /> Coming soon: written, but not run with a real model yet</span>
      </p>

      {/* Small screens: the same story, top to bottom. */}
      <ol className="space-y-3 lg:hidden">
        {steps.map((s) => (
          <li key={s.edge} className="tile p-5">
            <div className="flex items-center gap-2.5 font-semibold">
              {ends(s.edge).map((id, i) => (
                <span key={id} className="contents">
                  {i > 0 && <ArrowRight className="size-4 text-ink-3" aria-label="to" />}
                  <span className={cn("pix flex items-center gap-2 px-2.5 py-1.5 text-sm [--p:2px]", s.broken && i ? "bg-ember text-deep" : "bg-deep text-white")}>
                    <Glyph name={NODES[id].glyph} className="size-4" /> {NODES[id].title}
                  </span>
                </span>
              ))}
            </div>
            <h3 className="mt-4 font-display text-2xl leading-tight font-semibold tracking-tight">{s.title}</h3>
            <p className="mt-1.5 text-ink-2">{s.text}</p>
            <p className="mt-2 text-sm font-medium text-ink-3">{s.built === true ? "Built" : "Coming soon"}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
