"use client";

import { X } from "lucide-react";
import { Dialog as Radix } from "radix-ui";
import type { ReactNode } from "react";

export const Dialog = Radix.Root;
export const DialogTrigger = Radix.Trigger;
export const DialogClose = Radix.Close;

export function DialogContent({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Radix.Portal>
      <Radix.Overlay className="fixed inset-0 z-40 bg-deep/75" />
      <Radix.Content className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-1/2 overflow-y-auto pix bg-surface p-7 text-ink">
        <Radix.Title className="pr-10 font-display text-2xl font-semibold tracking-tight">{title}</Radix.Title>
        <Radix.Description className="mt-1 text-sm text-ink-2">{description}</Radix.Description>
        <div className="mt-5">{children}</div>
        <Radix.Close
          aria-label="Close"
          className="absolute top-4 right-4 pix grid size-9 place-items-center [--p:2px] text-ink-2 hover:bg-sunken hover:text-ink"
        >
          <X className="size-4" aria-hidden />
        </Radix.Close>
      </Radix.Content>
    </Radix.Portal>
  );
}
