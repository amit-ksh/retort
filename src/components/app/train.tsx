"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { ErrorNote } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/field";
import { errorText, plural, timeLabel } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";

type Run = FunctionReturnType<typeof api.runs.list>[number];
type Compare = NonNullable<Run["job"]>["compare"];

export function TrainButton({ run }: { run: Run }) {
  const train = useMutation(api.runs.train);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    try {
      await train({
        id: run._id,
        compare: String(form.get("compare")) as Compare,
        target: Number(form.get("target")) / 100,
      });
      setOpen(false);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">{run.status === "failed" ? "Train again" : "Train"}</Button>
      </DialogTrigger>
      <DialogContent
        title={`Train ${run.name}`}
        description={`Your trainer learns from ${plural(run.examples - run.tests, "example")} and is tested on ${plural(run.tests, "question")} it never saw.`}
      >
        <form onSubmit={submit} className="space-y-4">
          <Field label="An answer counts as correct when">
            <Select name="compare" defaultValue={run.job?.compare ?? "whole"}>
              <option value="whole">The whole answer matches</option>
              <option value="sentence">Its first sentence matches</option>
              <option value="json">Its JSON fields match</option>
            </Select>
          </Field>
          <Field label="Score it must reach, in percent">
            <Input
              name="target"
              type="number"
              min={1}
              max={100}
              step="any"
              defaultValue={Math.round((run.job?.target ?? 0.9) * 1000) / 10}
              required
            />
          </Field>
          <p className="text-sm text-ink-2">If {run.rentedModel} scores higher than this, its score becomes the bar.</p>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit">Start training</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** What the trainer is doing right now. */
export function Training({ run }: { run: Run }) {
  const cancel = useMutation(api.runs.cancel);
  const [error, setError] = useState("");
  const { step = 0, steps = 0 } = run.job ?? {};
  return (
    <div>
      {run.status === "queued" ? (
        <p className="text-ink-2">
          The next free trainer will pick this up. If none is running, start one from the{" "}
          <a href="/app/connect" className="font-medium text-ink underline underline-offset-4">
            Connect
          </a>{" "}
          page.
        </p>
      ) : (
        <>
          <div className="mb-2 flex justify-between gap-4 text-sm text-ink-2 tabular-nums">
            <span>{steps ? `Step ${step} of ${steps}` : "Loading the model"}</span>
            {run.heardAt && <span>Last heard {timeLabel(run.heardAt)}</span>}
          </div>
          <progress
            aria-label={`Training ${run.name}`}
            className="h-4 w-full appearance-none bg-sunken [&::-moz-progress-bar]:bg-owned [&::-webkit-progress-bar]:bg-sunken [&::-webkit-progress-value]:bg-owned"
            max={steps || 1}
            value={step}
          />
        </>
      )}
      <Button
        className="mt-5"
        size="sm"
        variant="soft"
        onClick={() => cancel({ id: run._id }).catch((e) => setError(errorText(e)))}
      >
        Cancel training
      </Button>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
