"use client";

import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { ErrorNote } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/field";
import { errorText } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";

type Props = { dataset: { _id: Id<"datasets">; workflowName: string; version: number; preferences: number } };

export function NewRun({ dataset }: Props) {
  const create = useMutation(api.runs.create);
  const router = useRouter();
  const [error, setError] = useState("");

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    try {
      await create({
        datasetId: dataset._id,
        baseModel: String(form.get("baseModel")),
        method: form.get("method") === "dpo" ? "dpo" : "sft",
      });
      router.push("/app/runs");
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm">Plan a run</Button>
      </DialogTrigger>
      <DialogContent
        title="Plan a training run"
        description={`From ${dataset.workflowName}, version ${dataset.version}. Next you can train it on your own GPU.`}
      >
        <form onSubmit={submit} className="space-y-4">
          <Field label="Base model, as named on Hugging Face">
            <Input name="baseModel" defaultValue="Qwen/Qwen3-0.6B" maxLength={128} required />
          </Field>
          <Field label="Method">
            <Select name="method" defaultValue="sft">
              <option value="sft">SFT: learn from the good answers</option>
              <option value="dpo" disabled={!dataset.preferences}>
                DPO: learn from corrected pairs
              </option>
            </Select>
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit">Create run</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
