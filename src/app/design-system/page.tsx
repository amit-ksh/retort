import type { Metadata } from "next";
import { Glyph, GLYPH_NAMES } from "@/components/brand/glyph";
import { Bottle, Landscape } from "@/components/brand/landscape";
import { Icon } from "@/components/brand/icon";
import { Logo } from "@/components/brand/logo";
import { ART } from "@/components/brand/palette";
import { Art } from "@/components/brand/scene";
import { DocHero, Part } from "@/components/docs/doc";
import { Compare, FloodDemo, Replay, Tokens } from "@/components/docs/specimens";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { pageMeta } from "@/lib/seo";

export const metadata: Metadata = pageMeta("/design-system", {
  title: "Design system: clouds you rent, a lake you own",
  description:
    "The logo, dithered pixel paintings, colors, type, glyphs, components and motion behind Retort, with live examples to play with.",
});

const SCENES = [
  ["clouds", "The cloud", "Rented. Capture, and the dashboard sky."],
  ["rain", "The rain", "People fixing answers, and runs a gate blocked."],
  ["still", "The still", "Teaching: a small model learning from a large one."],
  ["lake", "The lake", "Owned. Promoted runs, and endings."],
  ["hero", "The whole story", "First impressions."],
] as const;

export default function DesignSystemPage() {
  return (
    <main className="pb-16">
      <DocHero
        scene={{ name: "hero", focus: [0.7, 0.62] }}
        title="Clouds you rent. A lake you own."
        other={{ href: "/architecture", label: "Architecture" }}
      >
        One picture explains the product, so every part of the interface is made of it.
      </DocHero>

      <Part title="Logo" lede="The name stands in water. Above the line it is cloud, below it is lake, and the lake never stops moving.">
        <Replay />
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <div className="pix flex min-h-52 items-center justify-center gap-8 bg-white [--p:6px]">
            <Logo size={2} />
          </div>
          <div className="tile flex min-h-52 items-end justify-center gap-5 p-6">
            <Icon size={4} />
            <Icon size={2} />
            <Icon size={1} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon-small.png" alt="Retort, 16 pixel icon" width={16} height={16} className="pixels" />
          </div>
          <div className="tile flex min-h-52 items-center justify-center gap-7 p-8">
            <Icon motion="loop" size={3} />
            <p className="max-w-40 text-ink-2">Water rising and falling means loading.</p>
          </div>
        </div>
        <p className="mt-5 max-w-2xl text-ink-2">
          Scale it by whole numbers so pixels stay square. Use the icon where the word would be under 90 px wide. The 16 px icon is its own drawing, not a shrunk one. Files:{" "}
          <a className="underline underline-offset-4" href="/logo-word.svg" download>word</a>,{" "}
          <a className="underline underline-offset-4" href="/logo-icon.svg" download>icon</a>,{" "}
          <a className="underline underline-offset-4" href="/icon-512.png" download>icon at 512 px</a>.
        </p>
      </Part>

      <Part title="Artwork" lede="Paintings shrunk to their true pixel size and dithered to 14 colors. Drag to compare.">
        <Compare />
        <div className="pix mt-6 grid h-32 grid-cols-[repeat(14,1fr)]" role="img" aria-label="The 14 artwork colors, from deep teal through jade and ember to cream">
          {ART.map((c) => (
            <i key={c} style={{ background: `#${c}` }} />
          ))}
        </div>
        <ul className="mt-10 grid gap-x-3 gap-y-8 sm:grid-cols-2 lg:grid-cols-6">
          {SCENES.map(([name, title, text], i) => (
            <li key={name} className={i < 3 ? "lg:col-span-2" : "lg:col-span-3"}>
              <Art name={name} className="pix aspect-3/2 w-full [--p:6px]" />
              <h3 className="mt-3 text-xl font-semibold">{title}</h3>
              <p className="text-ink-2">{text}</p>
            </li>
          ))}
        </ul>
      </Part>

      <Part title="Data as places" lede="Where a number or a fingerprint matters, it becomes somewhere you can recognize.">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="tile">
            <Landscape value="Claims triage" level={0.4} className="aspect-2/1 w-full" />
            <div className="p-6">
              <h3 className="text-xl font-semibold">Waterline</h3>
              <p className="mt-1 text-ink-2">The height of the water is the owned share. This one is 40%.</p>
            </div>
          </div>
          <div className="tile">
            <div className="tex-deep flex justify-center gap-6 pt-5">
              <Bottle value="first" className="w-[104px]" />
              <Bottle value="second" className="w-[104px]" />
            </div>
            <div className="p-6">
              <h3 className="text-xl font-semibold">Bottles</h3>
              <p className="mt-1 text-ink-2">One per dataset, drawn from its hash.</p>
            </div>
          </div>
          <div className="tile p-6">
            <div className="flex h-28 items-end gap-1" aria-hidden>
              {[8, 14, 22, 30, 42, 50, 58].map((h) => (
                <div key={h} className="flex h-full flex-1 flex-col gap-0.5">
                  <i className="tex-ember flex-1" />
                  <i className="tex-jade" style={{ height: `${h}%` }} />
                </div>
              ))}
            </div>
            <h3 className="mt-5 text-xl font-semibold">Dithered bars</h3>
            <p className="mt-1 text-ink-2">Ember over jade, always in that order.</p>
          </div>
        </div>
      </Part>

      <Part title="Color" lede="Ember means rented and jade means owned, in every chart, badge and panel. Contrast is measured live against the panel color.">
        <Tokens />
      </Part>

      <Part title="Type">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="pix flex min-h-80 flex-col justify-between bg-ember p-8 text-deep [--p:6px]">
            <p className="font-display text-[clamp(7rem,15vw,13rem)] leading-[0.8] font-semibold tracking-[-0.06em]">34%</p>
            <p className="text-lg">Funnel Display 600, set large and tight</p>
          </div>
          <div className="tile flex flex-col justify-center p-8 [--p:6px]">
            <h3 className="font-display text-5xl font-semibold tracking-tight">Fix the answers</h3>
            <p className="mt-4 text-xl">Funnel Sans for everything you read or press. Never smaller than 14 px in running text.</p>
            <p className="payload mt-6 text-ink-2">Martian Mono, only for ids and code: claims-triage-v2-sft-1</p>
          </div>
        </div>
      </Part>

      <Part title="Glyphs" lede="Drawn on an 11 by 11 grid. Small controls use Lucide line icons.">
        <ul className="scope-dark pix tex-deep grid grid-cols-3 gap-y-10 p-8 text-center text-white [--p:6px] sm:grid-cols-5 lg:grid-cols-7">
          {GLYPH_NAMES.map((name) => (
            <li key={name}>
              <Glyph name={name} className="mx-auto size-[66px] text-mint" />
              <p className="mt-3">{name}</p>
            </li>
          ))}
        </ul>
      </Part>

      <Part title="Components" lede={<>Radix primitives with stepped corners, from <code className="payload">src/components/ui</code>.</>}>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="tile p-7">
            <h3 className="font-display text-2xl font-semibold tracking-tight">Buttons</h3>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button>Primary</Button>
              <Button variant="soft">Soft</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="danger">Discard</Button>
              <Button disabled>Disabled</Button>
            </div>
          </div>
          <div className="tile p-7">
            <h3 className="font-display text-2xl font-semibold tracking-tight">Field and badges</h3>
            <Input aria-label="Example field" placeholder="Where will it be used?" className="mt-5" />
            <div className="mt-4 flex flex-wrap gap-2">
              <Badge tone="rented">Rented</Badge>
              <Badge tone="owned">Owned</Badge>
              <Badge tone="critical">Error</Badge>
              <Badge>Unsure</Badge>
            </div>
          </div>
        </div>
      </Part>

      <Part title="Motion" lede="Artwork moves like pixels, in steps. With reduced motion on, scenes become still paintings and nothing slides.">
        <div className="grid gap-3 md:grid-cols-3">
          <FloodDemo />
          <div className="tile p-7">
            <h3 className="font-display text-2xl font-semibold tracking-tight">Drift</h3>
            <p className="mt-2 text-ink-2">Clouds move and water ripples at 12 frames a second. Hills hold still.</p>
          </div>
          <div className="tile p-7">
            <h3 className="font-display text-2xl font-semibold tracking-tight">Rise</h3>
            <p className="mt-2 text-ink-2">Headlines rise into place once, in under a second.</p>
          </div>
        </div>
      </Part>
    </main>
  );
}
