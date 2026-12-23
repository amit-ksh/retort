"use client";

import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Tabs } from "radix-ui";
import { useState, type ReactNode } from "react";
import { Gates } from "@/components/app/gates";
import { Art } from "./scene";

const Mark = ({ children }: { children: ReactNode }) => (
  <mark className="rounded bg-rented-wash px-1 text-rented-ink">{children}</mark>
);
const Good = ({ children }: { children: ReactNode }) => (
  <mark className="rounded bg-owned-wash px-1 text-owned-ink">{children}</mark>
);

const STEPS: { id: string; title: string; text: string; art: "clouds" | "rain" | "still" | "lake" | "hero"; panel: ReactNode }[] = [
  {
    id: "capture",
    art: "clouds",
    title: "Capture",
    text: "Your app sends the call after it happens. Sentry errors and customer overrides attach to it by id.",
    panel: (
      <pre className="payload pix bg-sunken p-4 whitespace-pre-wrap">
        {`{
  "id": "claims-triage-1001",
  "workflow": "claims-triage",
  "input": "Rear-ended at a red light on Tuesday. Bumper is cracked. My neck has been stiff since yesterday. Call me on `}
        <Mark>555-201-3344</Mark>
        {`.",
  "output": "Queue: Motor, standard."
}`}
      </pre>
    ),
  },
  {
    id: "redact",
    art: "hero",
    title: "Redact",
    text: "Emails, phone numbers, card numbers and SSNs are taken out before anything is written to the database.",
    panel: (
      <pre className="payload pix bg-sunken p-4 whitespace-pre-wrap">
        {`"input": "Rear-ended at a red light on Tuesday. Bumper is cracked. My neck has been stiff since yesterday. Call me on `}
        <Good>[phone]</Good>
        {`."

"redactions": 1`}
      </pre>
    ),
  },
  {
    id: "correct",
    art: "rain",
    title: "Correct",
    text: "The people who know the work fix the answer. A stiff neck makes this an injury claim, and the model missed it.",
    panel: (
      <div className="space-y-5 text-base">
        <div>
          <p className="mb-1 text-sm text-ink-2">The rented model said</p>
          <p className="text-ink-2 line-through decoration-rented decoration-2">Queue: Motor, standard.</p>
        </div>
        <div>
          <p className="mb-1 text-sm text-ink-2">Your claims handler said</p>
          <p className="font-medium">
            Queue: Motor, <Good>injury</Good>. Neck stiffness reported after a rear impact. An injury handler must call
            within one working day.
          </p>
        </div>
      </div>
    ),
  },
  {
    id: "teach",
    art: "still",
    title: "Teach",
    text: "Reviewed traces freeze into a versioned dataset your own GPU can train on, or that you download as JSONL.",
    panel: (
      <pre className="payload pix bg-sunken p-4 whitespace-pre-wrap">
        {`{
  "prompt":   [{ "role": "user", "content": "Rear-ended at a…" }],
  "chosen":   [{ "role": "assistant",
                 "content": "`}
        <Good>Queue: Motor, injury…</Good>
        {`" }],
  "rejected": [{ "role": "assistant",
                 "content": "`}
        <Mark>Queue: Motor, standard.</Mark>
        {`" }]
}`}
      </pre>
    ),
  },
  {
    id: "prove",
    art: "lake",
    title: "Prove",
    text: "Your model has to clear every gate you set. Miss one and there is no promote button.",
    panel: (
      <Gates
        gates={[
          { name: "Correct queue", rented: 0.91, owned: 0.94, minimum: 0.91 },
          { name: "Injury never missed", rented: 0.985, owned: 0.991, minimum: 0.985 },
          { name: "Valid format", rented: 0.99, owned: 0.999, minimum: 0.99 },
        ]}
      />
    ),
  },
];

export function OneTrace() {
  const [value, setValue] = useState(STEPS[0].id);
  const step = STEPS.find((s) => s.id === value)!;
  return (
    <MotionConfig reducedMotion="user">
      <Tabs.Root value={value} onValueChange={setValue}>
        <Tabs.List
          aria-label="Stages of one trace"
          className="mb-4 flex gap-1 pix overflow-x-auto bg-sunken p-1.5 [--p:3px] sm:inline-flex"
        >
          {STEPS.map((s) => (
            <Tabs.Trigger
              key={s.id}
              value={s.id}
              className="pix h-11 shrink-0 [--p:2px] px-4 font-medium text-ink-2 transition-colors -outline-offset-2 hover:text-ink data-[state=active]:bg-ink data-[state=active]:text-paper sm:px-6"
            >
              {s.title}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value={value} className="relative isolate pix bg-deep [--p:8px]">
          <AnimatePresence initial={false}>
            <motion.div
              key={step.art}
              className="absolute inset-0 -z-10"
              initial={{ opacity: 0, scale: 1.06 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            >
              <Art name={step.art} className="size-full" eager />
            </motion.div>
          </AnimatePresence>
          <div className="flex min-h-[560px] items-end justify-end p-3 sm:p-6 lg:min-h-[620px]">
            <motion.div
              key={value}
              initial={{ opacity: 0, y: 28 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="w-full pix max-w-[540px] bg-surface p-6 sm:p-8"
            >
              <h3 className="font-display text-3xl font-semibold tracking-tight">{step.title}</h3>
              <p className="mt-2 mb-6 text-ink-2">{step.text}</p>
              {step.panel}
            </motion.div>
          </div>
        </Tabs.Content>
      </Tabs.Root>
    </MotionConfig>
  );
}
