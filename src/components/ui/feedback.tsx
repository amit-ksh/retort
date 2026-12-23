import type { ReactNode } from "react";
import { Glyph, type GlyphName } from "@/components/brand/glyph";

export function Empty({ title, glyph = "layers", children }: { title: string; glyph?: GlyphName; children?: ReactNode }) {
  return (
    <div className="tile grid justify-items-center px-6 py-24 text-center">
      <Glyph name={glyph} className="size-22 text-owned" />
      <p className="mt-6 font-display text-2xl font-semibold tracking-tight">{title}</p>
      {children && <div className="mt-2 max-w-sm text-ink-2">{children}</div>}
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="pix bg-critical-wash [--p:3px] px-4 py-3 text-sm text-critical">
      {children}
    </p>
  );
}
