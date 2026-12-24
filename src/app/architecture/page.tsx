import type { Metadata } from "next";
import { Glyph, type GlyphName } from "@/components/brand/glyph";
import { Art } from "@/components/brand/scene";
import { DocHero, Part, State, type Built } from "@/components/docs/doc";
import { SystemMap } from "@/components/docs/system-map";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const metadata: Metadata = pageMeta("/architecture", {
  title: "Architecture: from rented AI to your own model",
  description:
    "Step through how Retort captures answers, trains a small model, tests it and hands over traffic. Every part says whether it is built.",
});

const LIFE: [title: string, text: string, built: Built][] = [
  ["Draft", "Pick a dataset, a base model and a method.", true],
  ["Training", "Your GPU picks it up and learns.", true],
  ["Grading", "Both models are scored on the same unseen questions.", true],
  ["Evaluated", "Gates decide whether it may be promoted.", true],
  ["Promoted", "An admin makes it the approved model.", true],
  ["Shadow", "It gets copies of live requests. Its answers are thrown away.", false],
  ["Serving", "It answers customers, with the rented model as backup.", "untried"],
  ["Retired", "Kept, and ready to come back.", true],
];

const BREAKS: [glyph: GlyphName, what: string, effect: string, back: string][] = [
  ["layers", "Convex goes down", "Capture stops. Live answers carry on.", "Your app retries with the same id, and nothing is stored twice."],
  ["cloud", "The rented model goes down", "Workflows you do not own yet fail, as they would without Retort.", "Your provider recovers."],
  ["chip", "Training dies halfway", "After ten quiet minutes, the next trainer starts a fresh attempt.", "Late replies from the old attempt are ignored."],
  ["gate", "A bad model gets promoted", "Your admin sees it in the scores or the queue.", "One click retires it."],
];

const TRUST: [glyph: GlyphName, risk: string, answer: string, built: boolean][] = [
  ["people", "Reading another team’s data", "The sign-in or key picks the workspace. Anything else reads as not found.", true],
  ["shield", "A stolen database", "Keys are hashed, and identifiers are removed before storage.", true],
  ["alert", "Forged error alerts", "Every alert’s signature is checked against its raw body.", true],
  ["gate", "Skipping quality checks", "Gates run inside the same transaction as the promotion.", true],
  ["flask", "Hostile check code", "It runs in a throwaway Daytona sandbox with no Retort secrets. Each result says whether the network was really off.", true],
  ["key", "A leaked app key", "It can only send. Reading a dataset takes a separate trainer key.", true],
  ["rain", "A flooded API", "Each workspace has its own limit.", true],
  ["cloud", "Training on answers you may not use", "Every model is blocked until an admin clears it.", true],
  ["phone", "Names spoken on a call", "AssemblyAI removes them before Retort sees the text. Then the recording is deleted.", true],
  ["record", "Names in typed text", "A model reads for them after the pattern pass.", false],
];

const PARTNERS: [name: string, job: string, built: Built][] = [
  ["Convex", "Data, permissions, live screens, HTTP and scheduling. A change and its audit entry share one transaction.", true],
  ["Sentry", "Knows which answers broke something. The webhook is built, the app SDK is next.", true],
  ["WorkOS", "Company sign-in, teams and roles. Its token picks the workspace.", true],
  ["Hedra", "The large model that answers first, and a GPU to rent for yours. Written, but not run on a paid account yet.", "untried"],
  ["Daytona", "Runs scoring code you write yourself, in a sandbox that is thrown away.", true],
  ["AssemblyAI", "Turns phone calls into redacted traces.", true],
  ["Entire", "Records how this code was built. Not part of the running system.", false],
];

const PLACES: { art: "clouds" | "still" | "lake"; title: string; text: string }[] = [
  { art: "clouds", title: "Hosted", text: "Convex Cloud, with your model served from Hedra." },
  { art: "still", title: "Your GPUs", text: "Convex Cloud and your machines. The trainer asks for work and posts scores." },
  { art: "lake", title: "Fully private", text: "Self-hosted Convex and your machines, or a sovereign setup arranged with Hedra." },
];

export default function ArchitecturePage() {
  return (
    <main className="pb-16">
      <DocHero
        scene={{ name: "lake", focus: [0.3, 0.55] }}
        title="From the cloud down to your lake"
        other={{ href: "/design-system", label: "Design system" }}
      >
        How Retort catches answers, teaches a model and hands over traffic, without becoming the reason your app stops.
      </DocHero>

      <Part title="Play the system" lede="Pick a story and step through it. Every part says whether it is built.">
        <SystemMap />
      </Part>

      <Part title="The life of a run">
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {LIFE.map(([title, text, built], i) => (
            <li key={title} className="tile relative flex min-h-56 flex-col p-6">
              {/* Water rises with every stage. */}
              <div className="tex-jade absolute inset-x-0 bottom-0" style={{ height: 8 + i * 6 }} aria-hidden />
              <h3 className="font-display text-3xl font-semibold tracking-tight">{title}</h3>
              <p className="mt-2 text-ink-2">{text}</p>
              <State built={built} className="mt-4" />
            </li>
          ))}
        </ol>
        <p className="mt-5 max-w-2xl text-ink-2">
          Promoting records the approved model. Your own app chooses which model to call. Soon the
          gateway can do that for you.
        </p>
      </Part>

      <Part title="When something breaks" lede="Your customers should never find out that Retort exists.">
        <div className="grid gap-3 md:grid-cols-2">
          {BREAKS.map(([glyph, what, effect, back]) => (
            <div key={what} className="scope-dark pix tex-deep p-7 text-white [--p:6px]">
              <Glyph name={glyph} className="size-14 text-[#ff8a4c]" />
              <h3 className="mt-6 font-display text-3xl leading-tight font-semibold tracking-tight">{what}</h3>
              <p className="mt-3 text-lg">{effect}</p>
              <p className="mt-2 text-lg text-mint">{back}</p>
            </div>
          ))}
        </div>
      </Part>

      <Part title="What nobody gets to do" lede="Each rule lives on the server, so no screen or script can skip it.">
        <ul className="grid gap-x-12 md:grid-cols-2">
          {TRUST.map(([glyph, risk, answer, built]) => (
            <li key={risk} className="flex gap-5 border-t-2 border-line py-6">
              <span className={cn("pix grid size-14 shrink-0 place-items-center [--p:3px]", built ? "bg-jade-deep text-white" : "bg-sunken text-ink-2")}>
                <Glyph name={glyph} className="size-7" />
              </span>
              <div>
                <h3 className="text-xl font-semibold">{risk}</h3>
                <p className="mt-1 text-ink-2">{answer}</p>
                <State built={built} className="mt-2" />
              </div>
            </li>
          ))}
        </ul>
      </Part>

      <Part title="Where it can run">
        <div className="grid gap-3 md:grid-cols-3">
          {PLACES.map((p) => (
            <div key={p.title} className="pix relative isolate flex min-h-[420px] items-end bg-deep p-7 text-white [--p:6px]">
              <Art name={p.art} focus={[p.art === "lake" ? 0.14 : 0.4, 0.4]} className="absolute inset-0 -z-10 size-full" />
              <div className="absolute inset-0 -z-10 bg-linear-to-t from-deep via-deep/45 via-45% to-transparent to-70%" />
              <div>
                <h3 className="font-display text-4xl font-semibold tracking-tight">{p.title}</h3>
                <p className="mt-2 text-lg leading-snug">{p.text}</p>
              </div>
            </div>
          ))}
        </div>
      </Part>

      <Part title="Who does what" lede="A partner is in only if it does a job nothing else here does.">
        <ul>
          {PARTNERS.map(([name, job, built]) => (
            <li key={name} className="grid items-baseline gap-x-8 gap-y-1 border-t-2 border-line py-5 md:grid-cols-[260px_minmax(0,1fr)_150px]">
              <h3 className="font-display text-3xl font-semibold tracking-tight">{name}</h3>
              <p className="text-lg text-ink-2">{job}</p>
              <State built={built} />
            </li>
          ))}
        </ul>
        <p className="mt-6 max-w-3xl text-ink-2">
          Left out for now: Mastra would store run state in a second place. Composio fits later, for review alerts.
          Firecrawl and Anchor Browser read the web, which nothing here needs. Supermemory is for memory, and datasets must
          be exact. Photon, Treg, Instabox and Git Cafe have no matching need yet.
        </p>
      </Part>
    </main>
  );
}
