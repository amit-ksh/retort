"use client";

import { useQuery } from "convex/react";
import { Moon, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { Glyph, type GlyphName } from "@/components/brand/glyph";
import { Icon } from "@/components/brand/icon";
import { Logo } from "@/components/brand/logo";
import { Scene } from "@/components/brand/scene";
import { cn } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";
import { JoinButtons, LeaveButton } from "./account";

// The sidebar and the page share queries. If the page hydrated after the
// sidebar's data arrived, its first render would not match the server HTML, so
// pages start only once hydration is done.
const noSubscription = () => () => {};
const useHydrated = () => useSyncExternalStore(noSubscription, () => true, () => false);

function ThemeToggle({ className }: { className?: string }) {
  const toggle = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("theme", next);
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Switch between light and dark"
      className={cn("pix grid size-10 place-items-center text-white [--p:2px] hover:bg-white/15", className)}
    >
      <Sun className="hidden size-[18px] dark:block" aria-hidden />
      <Moon className="size-[18px] dark:hidden" aria-hidden />
    </button>
  );
}

type Item = { href: string; label: string; glyph: GlyphName; waiting?: number };

function NavLink({ item, current }: { item: Item; current: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={current ? "page" : undefined}
      className="group pix relative flex items-center gap-3 px-3.5 font-medium text-ink-2 [--p:3px] hover:bg-white/10 hover:text-white aria-[current=page]:bg-white aria-[current=page]:text-deep max-lg:h-14 max-lg:flex-col max-lg:justify-center max-lg:gap-1 max-lg:px-1 max-lg:text-xs lg:h-12"
    >
      <Glyph name={item.glyph} className="group-aria-[current=page]:text-jade-deep" />
      {item.label}
      {!!item.waiting && (
        <span className="bg-ember px-1.5 text-xs leading-5 font-semibold text-deep tabular-nums max-lg:absolute max-lg:top-1 max-lg:left-1/2 max-lg:ml-2 max-lg:leading-4 lg:ml-auto lg:px-2">
          {item.waiting}
          <span className="sr-only"> waiting</span>
        </span>
      )}
    </Link>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const hydrated = useHydrated();
  const overview = useQuery(api.workspace.overview);
  const runs = useQuery(api.runs.list);
  const sum = (key: "pending" | "ready") => overview?.workflows.reduce((n, w) => n + w[key], 0);

  const items: Item[] = [
    { href: "/app", label: "Overview", glyph: "home" },
    { href: "/app/traces", label: "Traces", glyph: "rain", waiting: sum("pending") },
    { href: "/app/datasets", label: "Datasets", glyph: "flask", waiting: sum("ready") },
    {
      href: "/app/runs",
      label: "Runs",
      glyph: "gate",
      waiting: runs?.filter((r) => r.status === "evaluated" && r.passes).length,
    },
    { href: "/app/connect", label: "Connect", glyph: "key" },
    { href: "/app/audit", label: "Audit", glyph: "record" },
  ];

  return (
    <div className="lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-50 bg-ink px-4 py-2 text-paper focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      <aside className="scope-dark relative isolate z-20 bg-deep text-ink lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:p-4">
        <div className="flex h-16 items-center gap-3 px-4 lg:h-auto lg:px-2 lg:pt-3">
          <Link href="/" className="outline-offset-4">
            <Logo className="max-sm:w-[133px]!" />
          </Link>
          <div className="ml-auto flex items-center lg:hidden">
            <JoinButtons />
            <LeaveButton />
            <ThemeToggle />
          </div>
        </div>
        <nav
          aria-label="Workspace"
          className="max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:grid max-lg:grid-cols-6 max-lg:bg-deep max-lg:px-2 max-lg:pt-1.5 max-lg:pb-[max(6px,env(safe-area-inset-bottom))] lg:mt-9 lg:flex lg:flex-1 lg:flex-col lg:gap-1"
        >
          {items.map((item) => (
            <NavLink key={item.href} item={item} current={path === item.href} />
          ))}
        </nav>
        <JoinButtons className="mb-4 hidden gap-2 lg:flex [&>*]:flex-1" />
        <div className="hidden items-center justify-between pl-2 lg:flex">
          <div className="min-w-0 leading-tight text-white">
            <p className="truncate font-medium">{overview?.workspace.name ?? "\u00a0"}</p>
            <p className="text-sm">{overview?.workspace.isSample ? (overview.workspace.resets ? "Sample, resets nightly" : "Sample data") : (overview?.actor.name ?? "\u00a0")}</p>
          </div>
          <div className="flex shrink-0">
            <LeaveButton />
            <ThemeToggle />
          </div>
        </div>
      </aside>

      <main id="main" className="relative isolate min-h-dvh min-w-0">
        <div className="mx-auto w-full max-w-[1320px] px-4 pb-28 sm:px-6 lg:px-10 lg:pb-14">
          {hydrated ? children : <Loading />}
        </div>
      </main>
    </div>
  );
}

/** A full-width painting behind the top of a screen. */
export function Backdrop({ className, ...scene }: ComponentProps<typeof Scene>) {
  return (
    <div className={cn("dissolve-b absolute inset-x-0 top-0 -z-10 h-[400px]", className)}>
      <Scene {...scene} />
      <div className="absolute inset-0 bg-linear-to-r from-deep/85 via-deep/45 to-transparent max-sm:via-deep/60 max-sm:to-deep/40" />
    </div>
  );
}

export function PageTitle({
  title,
  scene,
  aside,
  children,
}: {
  title: string;
  scene: ComponentProps<typeof Scene>["name"];
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <Backdrop name={scene} focus={[0.5, scene === "clouds" ? 0.4 : 0.6]} />
      <div className="scope-dark flex min-h-[270px] flex-wrap items-end justify-between gap-x-10 gap-y-5 pt-10 pb-9 text-white lg:min-h-[300px]">
        <div className="rise">
          <h1 className="font-display text-[clamp(2.75rem,5vw,4.5rem)] leading-[0.98] font-semibold tracking-[-0.035em]">
            {title}
          </h1>
          {children && <p className="mt-4 max-w-lg text-lg leading-snug">{children}</p>}
        </div>
        {aside}
      </div>
    </>
  );
}

export function Loading() {
  return (
    <div className="grid min-h-[70dvh] place-items-center" role="status">
      <Icon motion="loop" size={3} />
      <span className="sr-only">Loading</span>
    </div>
  );
}

export function Swatch({ kind, className }: { kind: "rented" | "owned"; className?: string }) {
  return (
    <span aria-hidden className={cn("inline-block size-3", kind === "owned" ? "bg-owned" : "bg-rented", className)} />
  );
}
