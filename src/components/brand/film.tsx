"use client";

import { Play } from "lucide-react";
import { useRef, useState } from "react";

const FILE = "/video/retort-launch.mp4";
const ON_GITHUB = `https://raw.githubusercontent.com/amit-ksh/retort/main/public${FILE}`;

/** The launch film. Nothing but its picture loads until someone presses play. */
export function Film() {
  const video = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  return (
    <figure>
      <div className="relative overflow-hidden pix bg-deep [--p:8px]">
        <video
          ref={video}
          poster="/video/retort-launch.webp"
          width={1440}
          height={810}
          preload="none"
          playsInline
          controls={started}
          onPlay={() => setStarted(true)}
          aria-label="Retort launch film. The narration is also written on screen."
          className="block aspect-video h-auto w-full"
        >
          {/* GitHub carries the traffic. If it cannot, the browser moves on to our own copy. */}
          <source src={ON_GITHUB} type="video/mp4" />
          <source src={FILE} type="video/mp4" />
        </video>
        {!started && (
          <button
            type="button"
            aria-label="Play the launch film, 82 seconds, with sound"
            onClick={() => {
              setStarted(true);
              // Controls are showing by now, so a browser that refuses still leaves a way to play.
              video.current?.play().catch(() => {});
              video.current?.focus();
            }}
            className="group absolute inset-0 grid cursor-pointer place-items-center outline-offset-[-6px]"
          >
            <span className="pix flex h-16 items-center gap-3 bg-white px-6 text-lg font-medium text-deep [--p:4px] group-hover:bg-[#ffebcf] sm:h-20 sm:px-8 sm:text-xl">
              <Play className="size-6 fill-current" aria-hidden /> Play, 1:22
            </span>
          </button>
        )}
      </div>
      <figcaption className="mt-4 text-ink-2">
        Retort launch film, voice by{" "}
        <a href="https://elevenlabs.io" className="underline underline-offset-4">
          elevenlabs.io
        </a>
        . It shows the real app with sample data. The bank questions run is real. The Hedra features have not run on a paid account yet.
      </figcaption>
    </figure>
  );
}
