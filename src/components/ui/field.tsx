import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

const control =
  "pix-1 w-full border-2 border-line-strong bg-surface text-ink placeholder:text-ink-3 hover:border-ink-3";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium">{label}</span>
      {children}
    </label>
  );
}

export const Input = ({ className, ...props }: ComponentProps<"input">) => (
  <input className={cn(control, "h-12 px-3.5", className)} {...props} />
);

export const Select = ({ className, ...props }: ComponentProps<"select">) => (
  <select className={cn(control, "h-12 px-3.5", className)} {...props} />
);

export const Textarea = ({ className, ...props }: ComponentProps<"textarea">) => (
  <textarea className={cn(control, "min-h-24 px-3.5 py-3 leading-relaxed", className)} {...props} />
);
