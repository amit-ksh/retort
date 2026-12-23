import type { ReactNode } from "react";
import { Icon } from "@/components/brand/icon";
import { Scene } from "@/components/brand/scene";

/** The screen shown before a workspace opens. */
export function Door({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="relative isolate grid min-h-dvh place-items-center p-4">
      <Scene name="lake" focus={[0.4, 0.6]} className="scope-dark absolute inset-0 -z-10" />
      <div className="tile rise w-full max-w-lg p-7 sm:p-10">
        <Icon size={2} />
        <h1 className="mt-7 font-display text-4xl leading-[1.02] font-semibold tracking-[-0.03em] sm:text-5xl">{title}</h1>
        <div className="mt-4 text-lg text-ink-2">{children}</div>
      </div>
    </main>
  );
}
