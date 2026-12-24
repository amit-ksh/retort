import { SITE } from "@/lib/seo";

// The workspace is not blocked here. It asks not to be listed in its own tags,
// and a search engine has to read the page to see them.
export function GET() {
  return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
