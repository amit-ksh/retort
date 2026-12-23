"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { AddHedraKey, useHedraKey } from "@/components/app/hedra-key";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { ErrorNote } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/field";
import { browserSecret } from "@/lib/browser";
import { errorText, timeLabel } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";

type Run = FunctionReturnType<typeof api.runs.list>[number];
type Offer = FunctionReturnType<typeof api.hosting.offers>[number];

const HOURS = [1, 2, 4, 8, 24];
const dollars = (n: number) => `$${n.toFixed(2)}`;

function Host({ run }: { run: Run }) {
  const load = useAction(api.hosting.offers);
  const start = useMutation(api.hosting.start);
  const [open, setOpen] = useState(false);
  const [offers, setOffers] = useState<Offer[]>();
  const [picked, setPicked] = useState(0);
  const [hours, setHours] = useState(1);
  const [error, setError] = useState("");
  const offer = offers?.[picked];

  const change = (next: boolean) => {
    setOpen(next);
    setError("");
    if (next) load({ browser: browserSecret() }).then(setOffers, (e) => setError(errorText(e)));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!offer) return;
    try {
      await start({ runId: run._id, gpu: offer.model, hours, usdPerHour: offer.usdPerHour, browser: browserSecret() });
      setOpen(false);
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button size="sm">Host this model</Button>
      </DialogTrigger>
      <DialogContent
        title={`Host ${run.name}`}
        description="Rents a GPU from Hedra and serves the approved weights on it. It stops at the time you choose, or after 15 minutes without a request."
      >
        {offers?.length === 0 ? (
          <p>Hedra has no GPU for this account right now.</p>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <Field label="GPU">
              <Select value={picked} disabled={!offers} onChange={(e) => setPicked(Number(e.target.value))}>
                {offers?.map((o, i) => (
                  <option key={o.model} value={i}>
                    {o.model}, {o.memoryGb} GB, {dollars(o.usdPerHour)} an hour{o.free === false ? ", none free now" : ""}
                  </option>
                )) ?? <option value={0}>Reading prices</option>}
              </Select>
            </Field>
            <Field label="Stop after">
              <Select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {h} {h === 1 ? "hour" : "hours"}
                  </option>
                ))}
              </Select>
            </Field>
            {offer && (
              <p>
                At most <strong className="font-semibold">{dollars(offer.usdPerHour * hours)}</strong> from your Hedra credit.
              </p>
            )}
            <ErrorNote>{error}</ErrorNote>
            <Button type="submit" disabled={!offer}>
              Rent and host
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Where an approved model is running, or a way to run it. */
export function Hosting({ run }: { run: Run }) {
  const hosts = useQuery(api.hosting.list);
  const hedra = useHedraKey();
  const stop = useMutation(api.hosting.stop);
  const [error, setError] = useState("");
  if (!hosts || !hedra || run.status !== "promoted") return null;
  const host = hosts.find((h) => h.runId === run._id);
  const live = host?.status === "starting" || host?.status === "ready";
  return (
    <section className="mt-6 border-t-2 border-line pt-5" aria-label="Hosting" aria-live="polite">
      {host && (
        <p className="mb-4">
          <strong className="font-medium">
            {{ starting: "Starting", ready: "Serving", stopped: "Hosting stopped", failed: "Hosting failed" }[host.status]}
          </strong>{" "}
          <span className="text-ink-2">
            {live
              ? `on ${host.gpu} at ${dollars(host.usdPerHour)} an hour, until ${timeLabel(host.createdAt + host.hours * 3_600_000)} at the latest.`
              : (host.error ?? "")}
            {host.chargedUsd !== undefined && ` Cost so far: ${dollars(host.chargedUsd)}.`}
          </span>
        </p>
      )}
      {live ? (
        <Button size="sm" variant="soft" onClick={() => stop({ id: host._id }).catch((e) => setError(errorText(e)))}>
          Stop hosting
        </Button>
      ) : run.shared ? (
        hedra.canChange && (hedra.key ? <Host run={run} /> : <AddHedraKey>Host this model</AddHedraKey>)
      ) : (
        <p className="text-ink-2">
          The weights are only on your trainer. Serve them there, or train with <code className="payload">--share</code> to
          host them on a rented GPU.
        </p>
      )}
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}
