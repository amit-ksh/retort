import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 font-medium whitespace-nowrap transition-[background-color,border-color,color,transform] duration-150 active:translate-y-0.5 disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "pix bg-jade-deep text-white shadow-[inset_0_-4px_0_rgb(0_0_0/.28)] hover:bg-[#087a63]",
        soft: "pix bg-sunken text-ink hover:bg-line",
        outline: "pix-1 border-2 border-line-strong text-ink hover:border-ink",
        ghost: "pix text-ink-2 hover:bg-sunken hover:text-ink",
        danger: "pix text-critical hover:bg-critical-wash",
      },
      size: {
        sm: "h-9 px-3.5 text-sm [--p:2px]",
        md: "h-12 px-5 [--p:3px]",
        lg: "h-15 px-7 text-lg [--p:4px]",
        icon: "size-10 [--p:2px]",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

type Props = ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ className, variant, size, asChild, type, ...props }: Props) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      className={cn(buttonVariants({ variant, size }), className)}
      {...(asChild ? {} : { type: type ?? "button" })}
      {...props}
    />
  );
}
