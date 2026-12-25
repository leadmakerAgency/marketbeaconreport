import { fmtDate } from "@/lib/archive";
import { siteUrl } from "@/lib/site";
import { isUnpublished, POST_LABEL, type Post } from "@/lib/posts";
import { Article } from "@/components/Article";
import { PostFigure } from "@/components/PostFigure";

export const DESK_FOR_POST: Record<Post["tag"], string> = { weekly: "weekly-beacon", stocks: "stocks", mining: "mining-minerals", tech: "technology" };

/** A website post (content/posts/*.md): the public page at /briefings/<slug>, and the key-protected draft preview. */
export function PostPage({ post, preview = false }: { post: Post; preview?: boolean }) {
  const url = `${siteUrl()}/briefings/${post.slug}`;
  const org = { "@type": "Organization", "@id": `${siteUrl()}/#organization`, name: "Market Beacon Report", url: siteUrl(), logo: { "@type": "ImageObject", url: `${siteUrl()}/icon.svg` } };
  const deskUrl = `${siteUrl()}/desks/${DESK_FOR_POST[post.tag]}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "NewsArticle",
        headline: post.title,
        description: post.preview,
        datePublished: post.date,
        dateModified: post.updated ?? post.date,
        url,
        mainEntityOfPage: { "@type": "WebPage", "@id": url },
        image: post.image ? { "@type": "ImageObject", url: `${siteUrl()}${post.image.src}`, width: post.image.width, height: post.image.height, caption: post.image.caption || post.image.alt } : undefined,
        articleSection: POST_LABEL[post.tag],
        keywords: post.keywords.length ? post.keywords.join(", ") : undefined,
        inLanguage: "en",
        isAccessibleForFree: true,
        author: org,
        publisher: org,
        citation: post.sources.length ? post.sources.map((s) => ({ "@type": "CreativeWork", name: s.label, url: s.url })) : undefined,
        isBasedOn: post.via ? { "@type": post.via.official ? "CreativeWork" : "NewsArticle", url: post.via.url, publisher: { "@type": "Organization", name: post.via.label } } : undefined,
        about: post.tickers.length ? post.tickers.map((t) => ({ "@type": "Corporation", tickerSymbol: t })) : undefined,
      },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: siteUrl() }, { "@type": "ListItem", position: 2, name: POST_LABEL[post.tag], item: deskUrl }, { "@type": "ListItem", position: 3, name: post.title, item: url }] },
    ],
  };
  const status = preview ? (isUnpublished(post) ? "Draft preview, not published" : "Preview (this post is live)") : isUnpublished(post) ? "Not published (only visible locally)" : null;
  return (
    <>
      {!preview && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />}
      <section className="page-hero">
        <div className="wrap">
          <div className="eyebrow">
            {post.kind === "news" && <><span className="news-label">News</span> </>}
            {POST_LABEL[post.tag]} &middot; {fmtDate(post.date)}{status && <> &middot; {status}</>}
          </div>
          <h1 className="h1" style={{ maxWidth: "24ch" }}>{post.title}</h1>
          {post.preview && <p className="lede">{post.preview}</p>}
        </div>
      </section>
      <Article blocks={post.blocks} desk={DESK_FOR_POST[post.tag]} source={`post:${post.slug}`} disclosure={post.disclosure} figure={post.image ? <PostFigure img={post.image} /> : undefined}>
        {post.sources.length > 0 && (
          <div className="sources">
            <h2>Sources</h2>
            <ul>{post.sources.map((s) => <li key={s.url}><a href={s.url} rel="noopener nofollow" target="_blank">{s.label}</a></li>)}</ul>
          </div>
        )}
        {post.via && (
          post.via.official
            ? <p className="post-note">Based on an official announcement by <a href={post.via.url} rel="noopener" target="_blank">{post.via.label}</a>.</p>
            : <p className="post-note">First reported by <a href={post.via.url} rel="noopener" target="_blank">{post.via.label}</a>. Market Beacon checked the details against the sources above.</p>
        )}
        {post.aiAssisted && (
          <p className="post-note">Spotted an error? <a href="/contact">Tell us</a>.</p>
        )}
      </Article>
    </>
  );
}
