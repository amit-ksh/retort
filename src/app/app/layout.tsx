import type { Metadata } from "next";
import { Suspense } from "react";
import { Providers } from "@/components/app/providers";
import { Shell } from "@/components/app/shell";

export const metadata: Metadata = { title: "Workspace" };

export default function WorkspaceLayout({ children }: LayoutProps<"/app">) {
  return (
    <Providers>
      <Suspense>
        <Shell>{children}</Shell>
      </Suspense>
    </Providers>
  );
}
