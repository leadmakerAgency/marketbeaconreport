import { allPosts, postIndex } from "@/lib/posts";
import { siteUrl } from "@/lib/site";

// GET /api/posts/recent: the latest published posts, plus every slug and "first reported by" URL (drafts included).
// Read by the mining news robot in n8n so it doesn't repeat a story or a slug and can add internal links.
export const revalidate = 600;

export function GET() {
  const base = siteUrl();
  const posts = allPosts().slice(0, 60).map((p) => ({
    title: p.title,
    url: `${base}/briefings/${p.slug}`,
    slug: p.slug,
    desk: p.tag,
    kind: p.kind,
    date: p.date,
    preview: p.preview,
    keywords: p.keywords,
    tickers: p.tickers,
  }));
  const { slugs, viaUrls } = postIndex();
  return Response.json({ posts, slugs, via_urls: viaUrls });
}
