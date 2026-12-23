"use client";

import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/utils";

export default function WorkspaceError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md py-24 text-center">
      <h1 className="font-display text-3xl font-semibold tracking-tight">This page could not load</h1>
      <p className="mt-2 text-ink-2">{errorText(error)}</p>
      <Button className="mt-6" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
