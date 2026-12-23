"use client";

import { useMutation, useQuery } from "convex/react";
import { LoaderCircle, Phone, TriangleAlert } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { ErrorNote } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/field";
import { browserSecret } from "@/lib/browser";
import { errorText } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";

const MAX_MB = 20;

/** Adds a phone call. AssemblyAI writes it down with names and numbers removed. */
export function AddCall({ workflows }: { workflows: { _id: Id<"workflows">; name: string }[] }) {
  const calls = useQuery(api.calls.list);
  const isSample = useQuery(api.workspace.overview)?.workspace.isSample;
  const uploadUrl = useMutation(api.calls.uploadUrl);
  const add = useMutation(api.calls.add);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (calls?.state !== "ready") return null;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = form.get("file") as File;
    if (file.size > MAX_MB * 1024 * 1024) return setError(`Keep the recording under ${MAX_MB} MB.`);
    setBusy(true);
    setError("");
    try {
      const sent = await fetch(await uploadUrl(), { method: "POST", headers: { "Content-Type": file.type }, body: file });
      if (!sent.ok) throw new Error("upload");
      const { storageId } = (await sent.json()) as { storageId: Id<"_storage"> };
      const wrong = await add({
        file: storageId,
        workflowId: String(form.get("workflow")) as Id<"workflows">,
        name: String(form.get("name")),
        browser: browserSecret(),
      });
      if (wrong) setError(wrong);
      else setOpen(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="sm:ml-auto" disabled={workflows.length === 0}>
          <Phone aria-hidden /> Add a call
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Add a phone call"
        description="AssemblyAI writes it down and removes names, addresses and account numbers. The recording is deleted from both services afterwards."
      >
        <form onSubmit={submit} className="space-y-4">
          {isSample && (
            <p className="pix bg-sunken px-4 py-3 [--p:3px]">
              <strong className="font-medium">This sample is public.</strong> Anyone can read what is said in the call, so do
              not add a real one.
            </p>
          )}
          <Field label={`Recording, up to ${MAX_MB} MB`}>
            <Input name="file" type="file" accept="audio/*,video/*" required className="h-auto py-2.5" />
          </Field>
          <Field label="What was it about?">
            <Input name="name" maxLength={80} placeholder="Leave out the customer’s name" required />
          </Field>
          <Field label="Workflow">
            <Select name="workflow" required>
              {workflows.map((w) => (
                <option key={w._id} value={w._id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" disabled={busy}>
            {busy ? "Sending" : "Add call"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Calls that are still being written down, or could not be. */
export function CallProgress() {
  const calls = useQuery(api.calls.list)?.calls.filter((c) => c.status !== "ready");
  if (!calls?.length) return null;
  return (
    <ul className="mb-5 grid gap-2" aria-live="polite">
      {calls.map((c) => (
        <li key={c._id} className="pix flex items-center gap-3 bg-sunken px-5 py-3 [--p:3px]">
          {c.status === "working" ? (
            <LoaderCircle className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <TriangleAlert className="size-4 shrink-0 text-critical" aria-hidden />
          )}
          <span className="min-w-0">
            <strong className="font-medium">{c.name}</strong>{" "}
            <span className="text-ink-2">{c.status === "working" ? "is being written down" : c.error}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
