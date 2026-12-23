import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { Scene } from "@/components/brand/scene";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const wrap = "mx-auto w-full max-w-[1360px] px-4 sm:px-6";

export function DocHero({
  scene,
  title,
  other,
  children,
}: {
  scene: ComponentProps<typeof Scene>;
  title: string;
  other: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <header className="scope-dark relative isolate flex min-h-[min(78svh,680px)] flex-col justify-between text-white">
      <div className="dissolve-b absolute inset-0 -z-10">
        <Scene {...scene} />
        <div className="absolute inset-0 bg-linear-to-r from-deep/85 via-deep/40 to-transparent max-sm:via-deep/60 max-sm:to-deep/40" />
      </div>
      <div className={cn(wrap, "flex items-center justify-between py-6 sm:py-8")}>
        <Link href="/" className="outline-offset-4">
          <Logo motion="play" />
        </Link>
        <Button asChild className="bg-white text-deep hover:bg-[#ffebcf]">
          <Link href={other.href}>{other.label}</Link>
        </Button>
      </div>
      <div className={cn(wrap, "rise pb-32")}>
        <h1 className="max-w-4xl font-display text-[clamp(2.75rem,7vw,6.25rem)] leading-[0.96] font-semibold tracking-[-0.04em]">
          {title}
        </h1>
        <p className="mt-6 max-w-lg text-xl leading-snug">{children}</p>
      </div>
    </header>
  );
}

export function Part({ title, lede, children }: { title: string; lede?: ReactNode; children: ReactNode }) {
  return (
    <section className={cn(wrap, "py-14 sm:py-20")}>
      <h2 className="font-display text-[clamp(2.25rem,4.4vw,3.75rem)] leading-[1.02] font-semibold tracking-[-0.03em]">{title}</h2>
      {lede && <p className="mt-4 max-w-2xl text-lg text-ink-2">{lede}</p>}
      <div className="mt-9">{children}</div>
    </section>
  );
}

/** "untried" is coming soon: written and tested against a stand-in, but has not run for real. */
export type Built = boolean | "untried";

export function State({ built, className }: { built: Built; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 text-sm font-medium whitespace-nowrap",
        built ? "text-owned-ink" : "text-ink-2",
        className,
      )}
    >
      <i className={cn("size-3", built === true ? "bg-owned" : built ? "border-2 border-owned" : "border-2 border-line-strong")} />
      {built === true ? "Built" : built ? "Coming soon" : "Planned"}
    </span>
  );
}
