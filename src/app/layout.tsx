import type { Metadata } from "next";
import { Funnel_Display, Funnel_Sans, Martian_Mono } from "next/font/google";
import "./globals.css";

const display = Funnel_Display({ subsets: ["latin"], variable: "--next-display" });
const sans = Funnel_Sans({ subsets: ["latin"], variable: "--next-sans" });
const martian = Martian_Mono({ subsets: ["latin"], axes: ["wdth"], variable: "--next-martian" });

export const metadata: Metadata = {
  // The static site and the API share an address. Elsewhere Next.js works it out.
  metadataBase: process.env.STATIC_SITE === "true" ? new URL(process.env.NEXT_PUBLIC_CONVEX_SITE_URL!) : undefined,
  title: { default: "Retort: turn rented AI into a model you own", template: "%s · Retort" },
  description:
    "Retort turns production traces and human corrections into training sets, and checks a small open-weight model against the one you rent before it takes traffic.",
};

// Runs before paint so the page never flashes the wrong theme.
const THEME = `try{var t=localStorage.getItem("theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${martian.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
