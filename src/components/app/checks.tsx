"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { AddHedraKey, useHedraKey } from "@/components/app/hedra-key";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { ErrorNote } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { browserSecret } from "@/lib/browser";
import { errorText, percent, plural } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";

type Run = FunctionReturnType<typeof api.runs.list>[number];
type Check = FunctionReturnType<typeof api.checks.list>["checks"][number];

const STARTER = `# Return a score from 0 (wrong) to 1 (right) for one answer.
def grade(question, answer, approved):
    same = answer.strip().lower() == approved.strip().lower()
    short = len(answer) < 60
    return 1 if same and short else 0
`;

function OwnCheck({ run, lastCode }: { run: Run; lastCode: string | null }) {
  const grade = useMutation(api.checks.grade);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setError("");
    try {
      await grade({
        runId: run._id,
        name: String(form.get("name")),
        code: String(form.get("code")),
        minimum: Number(form.get("minimum")) / 100,
      });
      setOpen(false);
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="soft">
          Add your own check
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Add your own check"
        description="Your Python scores every held-back answer from both models, inside a throwaway Daytona sandbox. The result becomes a gate on this run."
      >
        <form onSubmit={submit} className="space-y-4">
          <Field label="Name">
            <Input name="name" maxLength={80} placeholder="Names a real topic" required />
          </Field>
          <Field label="Python">
            <Textarea name="code" rows={9} defaultValue={lastCode ?? STARTER} spellCheck={false} required className="payload" />
          </Field>
          <Field label="Score it must reach, in percent">
            <Input name="minimum" type="number" min={1} max={100} step="any" defaultValue={90} required />
          </Field>
          <p className="text-sm text-ink-2">
            If the rented model scores higher, its score becomes the bar. A gate cannot be removed once it has a score.
          </p>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit">Run check</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Model = FunctionReturnType<typeof api.checks.models>[number];

function Compare({ run }: { run: Run }) {
  const load = useAction(api.checks.models);
  const compare = useMutation(api.checks.compare);
  const [open, setOpen] = useState(false);
  const [models, setModels] = useState<Model[]>();
  const [error, setError] = useState("");
  const change = (next: boolean) => {
    setOpen(next);
    setError("");
    if (next && !models) load({ browser: browserSecret() }).then(setModels, (e) => setError(errorText(e)));
  };
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    try {
      await compare({ runId: run._id, model: String(new FormData(e.currentTarget).get("model")), browser: browserSecret() });
      setOpen(false);
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button size="sm" variant="soft">
          Ask a large model
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Ask a large model"
        description={`A model rented from Hedra answers the same ${plural(run.tests, "question")}, so you can see how close yours comes. This spends your Hedra credit.`}
      >
        <form onSubmit={submit} className="space-y-4">
          <Field label="Model">
            <Select name="model" disabled={!models} required>
              {models ? (
                models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}, ${m.input.toFixed(2)} in and ${m.output.toFixed(2)} out per million tokens
                  </option>
                ))
              ) : (
                <option>Reading the list</option>
              )}
            </Select>
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" disabled={!models}>
            Ask it
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function said(check: Check) {
  if (check.status === "running") return "Working on it.";
  if (check.status === "failed") return check.error;
  const score = `${percent(check.score ?? 0, 1)} on ${plural(check.tests ?? 0, "question")}`;
  if (check.kind === "rented") return `${score}. For comparison only, it is not a gate.`;
  return check.offline ? `${score}, with no internet access.` : `${score}. This sandbox could reach some of the internet.`;
}

/** Extra tests for a run. A comparison is also open once it is approved. */
export function Checks({ run }: { run: Run }) {
  const data = useQuery(api.checks.list, { runId: run._id });
  const hedra = useHedraKey();
  if (!data) return null;
  const open = run.status === "evaluated";
  const canGrade = open && data.graders === "ready" && data.hasAnswers;
  const canCompare = (open || run.status === "promoted") && !!hedra?.available && hedra.canChange && run.tests > 0;
  if (!canGrade && !canCompare && data.checks.length === 0) return null;
  return (
    <section className="mt-6 border-t-2 border-line pt-5" aria-label="More tests">
      {data.checks.length > 0 && (
        <ul className="mb-4 grid gap-1.5" aria-live="polite">
          {data.checks.map((c) => (
            <li key={c._id}>
              <strong className="font-medium">{c.name}</strong>{" "}
              <span className={c.status === "failed" ? "text-critical" : "text-ink-2"}>{said(c)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {canGrade && <OwnCheck run={run} lastCode={data.lastCode} />}
        {canCompare && (hedra.key ? <Compare run={run} /> : <AddHedraKey>Ask a large model</AddHedraKey>)}
      </div>
    </section>
  );
}
