import type { Metadata, Viewport } from "next";
import { Funnel_Display, Funnel_Sans, Martian_Mono } from "next/font/google";
import { DESCRIPTION, NAME, SITE, TITLE } from "@/lib/seo";
import "./globals.css";

const display = Funnel_Display({ subsets: ["latin"], variable: "--next-display" });
const sans = Funnel_Sans({ subsets: ["latin"], variable: "--next-sans" });
const martian = Martian_Mono({ subsets: ["latin"], axes: ["wdth"], variable: "--next-martian" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  applicationName: NAME,
  title: { default: TITLE, template: "%s · Retort" },
  description: DESCRIPTION,
};

export const viewport: Viewport = { themeColor: "#071a1f" };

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
