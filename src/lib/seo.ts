import type { Metadata } from "next";

export const NAME = "Retort";
export const TITLE = "Retort: turn rented AI into a model you own";
export const DESCRIPTION =
  "Model distillation from your team’s corrections. Retort trains a small open-weight model you own, and blocks it until it passes every test you set.";
export const GITHUB = "https://github.com/amit-ksh/retort";

/** The public address. The static site shares one with the API; a server host sets SITE_URL. */
export const SITE =
  process.env.SITE_URL ||
  (process.env.STATIC_SITE === "true" ? process.env.NEXT_PUBLIC_CONVEX_SITE_URL! : "http://localhost:4310");

/** Pages search engines should list. The sitemap is made from this. */
export const PUBLIC_PAGES = ["/", "/architecture", "/design-system"] as const;

/**
 * Tags for a public page. Its share picture is the opengraph-image.png beside
 * it: a page that sets openGraph does not inherit the picture of its parent.
 */
export function pageMeta(path: (typeof PUBLIC_PAGES)[number], meta: Pick<Metadata, "title" | "description">): Metadata {
  return {
    ...meta,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: NAME, locale: "en_US", url: path },
  };
}

/** What the landing page is about, for search engines. States only what the page itself says. */
export const STRUCTURED = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": `${SITE}/#site`, name: NAME, url: `${SITE}/`, description: DESCRIPTION, inLanguage: "en" },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE}/#app`,
      name: NAME,
      url: `${SITE}/`,
      description: DESCRIPTION,
      image: `${SITE}/opengraph-image.png`,
      screenshot: `${SITE}/art/app.webp`,
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Web",
      sameAs: [GITHUB],
    },
    {
      "@type": "VideoObject",
      "@id": `${SITE}/#film`,
      name: "Retort launch film",
      description:
        "How Retort turns a team’s corrections into a small model of its own, shown in the real app with sample data.",
      thumbnailUrl: [`${SITE}/video/retort-launch.webp`],
      contentUrl: `${SITE}/video/retort-launch.mp4`,
      uploadDate: "2026-12-24T00:00:00Z",
      duration: "PT1M22S",
      inLanguage: "en",
      about: { "@id": `${SITE}/#app` },
    },
  ],
};
