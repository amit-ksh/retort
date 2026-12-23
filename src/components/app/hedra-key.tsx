"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { ErrorNote } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { browserSecret } from "@/lib/browser";
import { errorText, timeLabel } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";

/** The Hedra key this person can use, if they or their team added one. */
export const useHedraKey = () => useQuery(api.vault.mine, { browser: browserSecret() });

/** A button that asks for a Hedra key. Wears the name of whatever needs it. */
export function AddHedraKey({ children, variant = "soft" }: { children: string; variant?: "soft" | "outline" }) {
  const mine = useHedraKey();
  const save = useAction(api.vault.save);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!mine?.available || !mine.canChange) return null;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const key = String(new FormData(e.currentTarget).get("key"));
    setBusy(true);
    setError("");
    try {
      await save({ key, browser: browserSecret() });
      setOpen(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setError("");
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant={variant}>
          {children}
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Add your Hedra key"
        description="Large models and rented GPUs run on your own Hedra account, and Hedra bills you directly."
      >
        <form onSubmit={submit} className="space-y-4">
          <Field label="Hedra API key">
            <Input name="key" type="password" autoComplete="off" spellCheck={false} minLength={16} maxLength={400} required />
          </Field>
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
            <li>Retort checks it with Hedra, which is free, then stores it encrypted. It is never shown again.</li>
            <li>
              {mine.isSample
                ? "This sample is public, so only this browser can use your key. It is deleted within a day, when the sample starts over."
                : "Admins here can spend with it. It also answers gateway requests, and drafts answers to phone calls."}
            </li>
            <li>
              Make one at{" "}
              <a href="https://www.hedra.com/develop/api-keys" target="_blank" rel="noreferrer" className="underline underline-offset-4">
                hedra.com
              </a>
              , and delete it there when you are done.
            </li>
          </ul>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" disabled={busy}>
            {busy ? "Checking with Hedra" : "Add key"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The key in use, with a way to change or remove it. */
export function HedraKey() {
  const mine = useHedraKey();
  const remove = useMutation(api.vault.remove);
  const [error, setError] = useState("");
  if (!mine) return null;
  return (
    <div className="mt-4 bg-sunken p-5">
      {!mine.available ? (
        <p className="text-ink-2">Hedra keys cannot be added yet, because KEY_SECRET is not set in Convex.</p>
      ) : mine.key ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">
              Your Hedra key ends in <span className="payload">{mine.key.ending}</span>
            </p>
            <p className="text-sm text-ink-2">
              {mine.isSample ? "Only this browser can use it." : `Added by ${mine.key.addedBy}.`} Added {timeLabel(mine.key.createdAt)}.
            </p>
          </div>
          {mine.canChange && (
            <div className="flex gap-2">
              <AddHedraKey variant="outline">Replace</AddHedraKey>
              <Button size="sm" variant="danger" onClick={() => remove({ browser: browserSecret() }).catch((e) => setError(errorText(e)))}>
                Remove
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p>{mine.canChange ? "Bring your own Hedra key to use both." : "An admin can add a Hedra key to use both."}</p>
          <AddHedraKey variant="outline">Add your Hedra key</AddHedraKey>
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
