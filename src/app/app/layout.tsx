import type { Metadata } from "next";
import { Suspense } from "react";
import { Providers } from "@/components/app/providers";
import { Shell } from "@/components/app/shell";

// The sample changes all day and starts over every night, so search engines should not list it.
export const metadata: Metadata = { title: "Workspace", robots: { index: false, follow: true } };

export default function WorkspaceLayout({ children }: LayoutProps<"/app">) {
  return (
    <Providers>
      <Suspense>
        <Shell>{children}</Shell>
      </Suspense>
    </Providers>
  );
}
