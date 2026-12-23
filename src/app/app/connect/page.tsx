"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Check, Copy } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Partners } from "@/components/app/partners";
import { Loading, PageTitle } from "@/components/app/shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorNote } from "@/components/ui/feedback";
import { Input, Select } from "@/components/ui/field";
import { errorText, timeLabel } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </Button>
  );
}

export default function ConnectPage() {
  const keys = useQuery(api.workspace.listKeys);
  const partners = useQuery(api.workspace.partners);
  const createKey = useAction(api.workspace.createKey);
  const revokeKey = useMutation(api.workspace.revokeKey);
  const [secret, setSecret] = useState<{ kind: "app" | "trainer"; key: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!keys) return <Loading />;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    try {
      const data = new FormData(form);
      const kind = data.get("kind") === "trainer" ? "trainer" : "app";
      setSecret({ kind, key: await createKey({ name: String(data.get("name")), kind }) });
      form.reset();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const show = (kind: "app" | "trainer") => (secret?.kind === kind ? secret.key : `rt_your_${kind}_key`);
  const trainer = `pip install -r trainer/requirements.txt
export RETORT_URL=${process.env.NEXT_PUBLIC_CONVEX_SITE_URL}
export RETORT_KEY=${show("trainer")}
python trainer/train.py`;
  const snippet = `curl -X POST ${process.env.NEXT_PUBLIC_CONVEX_SITE_URL}/v1/traces \\
  -H "Authorization: Bearer ${show("app")}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "id": "req-001",
    "workflow": "claims-triage",
    "model": "deepseek-v4.1-flash",
    "input": "Hail dented the bonnet. Call me on 555-201-3344.",
    "output": "Queue: Motor, standard.",
    "confidence": 0.55
  }'`;

  const gateway = `curl -X POST ${process.env.NEXT_PUBLIC_CONVEX_SITE_URL}/v1/chat/completions \\
  -H "Authorization: Bearer ${show("app")}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "claims-triage",
    "messages": [
      { "role": "user", "content": "Hail dented the bonnet." }
    ]
  }'`;

  return (
    <>
      <PageTitle title="Connect your app" scene="clouds">
        Send each model call to Retort after it happens, and Retort is never in the path of a live request.
      </PageTitle>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="grid gap-4">
        <section className="tile p-6 sm:p-8">
          <h2 className="mb-4 font-display text-2xl font-semibold tracking-tight">1. Create a key</h2>
          <form onSubmit={submit} className="flex flex-wrap gap-2">
            <Input
              name="name"
              aria-label="Key name"
              placeholder="Where will it be used?"
              maxLength={60}
              required
              className="min-w-52 flex-1"
            />
            <Select name="kind" aria-label="What the key can do" className="w-auto">
              <option value="app">App: sends traces</option>
              <option value="trainer">Trainer: reads datasets</option>
            </Select>
            <Button type="submit" disabled={busy}>
              Create key
            </Button>
          </form>
          <div className="mt-3">
            <ErrorNote>{error}</ErrorNote>
          </div>
          {secret && (
            <div className="mt-3 pix bg-owned-wash [--p:3px] p-5">
              <p className="text-sm font-medium">Copy this now. It is not shown again.</p>
              <div className="mt-2 flex items-center gap-3">
                <code className="payload min-w-0 flex-1 break-all">{secret.key}</code>
                <CopyButton text={secret.key} />
              </div>
            </div>
          )}
          {keys.length > 0 && (
            <ul className="mt-6 divide-y divide-line">
              {keys.map((k) => (
                <li key={k._id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{k.name}</p>
                    <p className="text-sm text-ink-2">
                      <span className="payload">{k.prefix}…</span> {k.kind === "app" ? "App" : "Trainer"} key, created {timeLabel(k.createdAt)}
                    </p>
                  </div>
                  {k.revokedAt ? (
                    <Badge>Revoked</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => revokeKey({ id: k._id }).catch((e) => setError(errorText(e)))}
                    >
                      Revoke
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <Partners />
        <section className="tile p-6 sm:p-8">
          <h2 className="mb-4 font-display text-2xl font-semibold">Also available</h2>
          <dl className="space-y-4">
            {[
              ["/v1/overrides", "Send the answer a person settled on. If it matches the model’s, the trace is accepted."],
              ["/v1/evaluations", "If you train somewhere else, send the scores with a trainer key."],
              ["/webhooks/sentry", "Tag errors with retort.trace_id and Sentry alerts attach to the matching trace."],
            ].map(([path, text]) => (
              <div key={path}>
                <dt className="payload">{path}</dt>
                <dd className="text-ink-2">{text}</dd>
              </div>
            ))}
          </dl>
        </section>
        </div>
        <div className="grid min-w-0 gap-4">
        <section className="scope-dark pix tex-deep min-w-0 p-6 text-ink sm:p-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold tracking-tight">2. Send a trace</h2>
            <CopyButton text={snippet} />
          </div>
          <pre className="payload overflow-x-auto bg-black/30 p-5" tabIndex={0}>
            {snippet}
          </pre>
          <p className="mt-4 text-ink-2">
            The phone number in this example is removed before the trace is stored. Try it, then open Traces.
          </p>
        </section>
        <section className="scope-dark pix tex-deep min-w-0 p-6 text-ink sm:p-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold tracking-tight">3. Start a trainer</h2>
            <CopyButton text={trainer} />
          </div>
          <pre className="payload overflow-x-auto bg-black/30 p-5" tabIndex={0}>
            {trainer}
          </pre>
          <p className="mt-4 text-ink-2">
            Run this on your own machine. An NVIDIA GPU is much faster, but small models train without one. It asks Retort
            for work, so it can sit behind your firewall. The finished weights stay there, unless you add{" "}
            <code className="payload">--share</code> to host them.
          </p>
        </section>
        <section className="scope-dark pix tex-deep min-w-0 p-6 text-ink sm:p-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold tracking-tight">4. Or use the gateway</h2>
            {partners?.rented === "coming soon" ? <Badge>Coming soon</Badge> : <CopyButton text={gateway} />}
          </div>
          <pre className="payload overflow-x-auto bg-black/30 p-5" tabIndex={0}>
            {gateway}
          </pre>
          <p className="mt-4 text-ink-2">
            One address that picks the model for you, in OpenAI’s format. Your hosted model answers. If it fails or takes over
            ten seconds, the rented one does. Every answer becomes a trace.
          </p>
        </section>
        </div>
      </div>
    </>
  );
}
