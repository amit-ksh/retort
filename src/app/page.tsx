import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Film } from "@/components/brand/film";
import { Glyph } from "@/components/brand/glyph";
import { Logo } from "@/components/brand/logo";
import { OneTrace } from "@/components/brand/one-trace";
import { Art, Scene } from "@/components/brand/scene";
import { Button } from "@/components/ui/button";
import { SIGN_IN } from "@/lib/auth";
import { pageMeta, STRUCTURED } from "@/lib/seo";

export const metadata: Metadata = pageMeta("/", {});

const wrap = "mx-auto w-full max-w-[1360px] px-4 sm:px-6";
const heading = "font-display text-[clamp(2.25rem,4.6vw,4rem)] leading-[1.02] font-semibold tracking-[-0.03em]";
const onArt = "bg-white text-deep hover:bg-[#ffebcf]";

export default function Home() {
  return (
    <div className="bg-surface">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED).replaceAll("<", "\\u003c") }}
      />
      <section className="scope-dark p-2 text-white sm:p-3">
        <div className="relative isolate overflow-hidden flex min-h-[min(calc(100svh-24px),960px)] flex-col pix [--p:8px]">
          <Scene name="hero" focus={[0.79, 0.7]} className="-z-10" />
          <div className="absolute inset-x-0 top-0 -z-10 h-3/5 bg-linear-to-b from-deep via-deep/80 to-transparent sm:hidden" />
          <header className="flex items-center justify-between p-5 sm:px-10 sm:py-8">
            <Link href="/" className="outline-offset-4">
              <Logo motion="play" className="max-sm:w-[133px]!" />
            </Link>
            <nav aria-label="Main" className="flex items-center gap-2">
              <a href="#one-trace" className="pix hidden h-12 items-center bg-deep px-4 [--p:3px] font-medium hover:bg-deep-2 sm:flex">
                How it works
              </a>
              {SIGN_IN && (
                <a href="/sign-in" className="pix flex h-12 items-center bg-deep px-3 font-medium whitespace-nowrap [--p:3px] hover:bg-deep-2 sm:px-4">
                  Sign in
                </a>
              )}
              <Button asChild className={`max-sm:px-4 ${onArt}`}>
                {SIGN_IN ? <a href="/sign-up">Sign up</a> : <Link href="/app">Open sample</Link>}
              </Button>
            </nav>
          </header>
          <div className="rise max-w-[760px] px-5 pt-6 sm:px-10 sm:pt-[5vh]">
            <h1 className="font-display text-[clamp(2.75rem,6.2vw,5.75rem)] leading-[0.98] font-semibold tracking-[-0.035em]">
              Turn rented AI into a model you own
            </h1>
            <p className="mt-6 max-w-[27rem] text-lg leading-relaxed text-white sm:text-xl sm:leading-relaxed">
              Your team already fixes the cloud’s mistakes. Retort turns those fixes into lessons for a small model of
              your own.
            </p>
            <Button asChild size="lg" className={`mt-8 max-sm:px-5 ${onArt}`}>
              <Link href="/app">
                Explore the sample workspace <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <main>
        <section id="film" className={`${wrap} scroll-mt-6 pt-24 sm:pt-32`}>
          <h2 className={`${heading} mb-10 max-w-4xl`}>Watch a small model learn the job</h2>
          <Film />
        </section>

        <section className={`${wrap} py-24 sm:py-32`}>
          <h2 className={`${heading} max-w-4xl`}>See how much of your AI is really yours</h2>
          <p className="mt-5 max-w-xl text-lg text-ink-2">
            The waterline is a live number: the share of answers that came from your own models last week. Move a
            workflow to your own model and the water rises.
          </p>
          <div className="relative isolate overflow-hidden mt-12 pix bg-deep [--p:8px] pt-8 pl-6 sm:pt-20 sm:pl-24">
            <Art name="clouds" className="absolute inset-0 -z-10 size-full" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/art/app.webp"
              srcSet="/art/app-1440.webp 1440w, /art/app.webp 2560w"
              sizes="(min-width: 1360px) 1216px, max(720px, 92vw)"
              width={2560}
              height={1600}
              alt="The Retort dashboard. A lake fills 34% of the main panel, beside a card saying 13 answers need a second look."
              loading="lazy"
              className="w-full min-w-[720px] "
            />
          </div>
        </section>

        <section id="one-trace" className={`${wrap} scroll-mt-6 pb-24 sm:pb-32`}>
          <h2 className={`${heading} mb-10 max-w-4xl`}>Follow one bad answer from cloud to lake</h2>
          <OneTrace />
        </section>

        <section className={`${wrap} pb-24 sm:pb-32`}>
          <h2 className={`${heading} mb-10 max-w-4xl`}>Made for people who answer to auditors</h2>
          <div className="grid gap-3 sm:gap-4 md:grid-cols-2 lg:grid-cols-12">
            <div className="flex min-h-80 flex-col justify-between pix [--p:8px] bg-ember p-8 text-deep lg:col-span-7">
              <Glyph name="gate" className="size-28" />
              <div>
                <h3 className="font-display text-3xl font-semibold tracking-tight">No pass, no promotion</h3>
                <p className="mt-2 max-w-md text-lg">
                  A run that misses one gate cannot be promoted. Not by an admin, not through the API.
                </p>
              </div>
            </div>
            <div className="flex min-h-80 flex-col justify-between pix [--p:8px] bg-jade-deep p-8 text-white lg:col-span-5">
              <Glyph name="people" className="size-28" />
              <div>
                <h3 className="font-display text-3xl font-semibold tracking-tight">Teams stay apart</h3>
                <p className="mt-2 text-lg">The server decides whose data you see. No request can name another workspace.</p>
              </div>
            </div>
            <div className="flex min-h-80 flex-col justify-between pix [--p:8px] tex-deep p-8 text-white lg:col-span-5">
              <Glyph name="record" className="size-28 text-mint" />
              <div>
                <h3 className="font-display text-3xl font-semibold tracking-tight">Exports leave a record</h3>
                <p className="mt-2 text-lg">Data cannot leave without an audit entry. Both happen in one transaction.</p>
              </div>
            </div>
            <div className="relative isolate overflow-hidden flex min-h-80 flex-col justify-end pix [--p:8px] bg-deep p-8 text-white lg:col-span-7">
              <Art name="still" focus={[0.5, 0.42]} className="absolute inset-0 -z-10 size-full" />
              <div className="absolute inset-0 -z-10 bg-linear-to-t from-deep via-deep/50 to-transparent" />
              <h3 className="font-display text-3xl font-semibold tracking-tight">Lessons stay bottled</h3>
              <p className="mt-2 max-w-md text-lg">
                Each dataset is frozen and fingerprinted, so you can show exactly what a model learned from.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="scope-dark p-2 text-white sm:p-3">
        <div className="pix relative isolate overflow-hidden flex h-[max(680px,min(96svh,980px))] flex-col items-center bg-deep p-6 [--p:8px] sm:p-10">
          {/* The painting's horizon is 61.5% down. Focusing there pins it, so the name can stand in the lake. */}
          <Scene name="lake" focus={[0.3, 0.615]} className="-z-10" />
          <div className="absolute inset-x-0 bottom-0 -z-10 h-40 bg-linear-to-t from-deep to-transparent" />
          <h2 className={`${heading} mt-6 max-w-3xl text-center sm:mt-8`}>The rain is already falling. Keep it.</h2>
          <Button asChild size="lg" className={`mt-8 ${onArt}`}>
            <Link href="/app/traces">
              Fix your first answer <ArrowRight aria-hidden />
            </Link>
          </Button>
          <div className="absolute top-[61.5%] left-1/2 w-[min(86%,1000px)] -translate-x-1/2 -translate-y-[62%]">
            <Logo size="fluid" />
          </div>
          <nav aria-label="Project" className="mt-auto flex gap-8 text-lg font-medium">
            <Link href="/design-system" className="underline-offset-4 hover:underline">
              Design system
            </Link>
            <Link href="/architecture" className="underline-offset-4 hover:underline">
              Architecture
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
