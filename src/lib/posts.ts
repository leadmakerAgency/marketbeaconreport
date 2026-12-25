import "server-only";
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { Marked, type Tokens } from "marked";
import { imageSize } from "image-size";

// Website posts, written in Sveltia CMS (/admin) and stored as Markdown in content/posts/.
// Each becomes a page at /briefings/<slug> and appears in the archive, on desk pages and in the
// homepage card alongside sent Brevo briefings.

/** Posts from an automation that still writes the old caption show "Illustration." too. */
const photoCaption = (caption: string) => (/^AI[- ]generated (illustration|image)\.?$/i.test(caption.trim()) ? "Illustration." : caption);

export type PostImage = { src: string; width: number; height: number; alt: string; caption: string; credit: string; creditUrl: string; license: string; licenseUrl: string };

export type Post = {
  slug: string;
  title: string;
  preview: string;
  tag: "weekly" | "stocks" | "mining" | "tech";
  date: string; // ISO date
  /** Last meaningful edit, if set in the front matter (ISO date). */
  updated?: string;
  draft: boolean;
  /** Search phrases the post is written for. Used in metadata and structured data only. */
  keywords: string[];
  disclosure?: string;
  /** "news" for dated news briefings, "explainer" (default) for evergreen pieces. */
  kind: "news" | "explainer";
  /** Who the story comes from, credited and linked on the page. `official` = the company or authority itself, not a news outlet. */
  via?: { label: string; url: string; official: boolean };
  /** Researched and drafted with AI tools (internal record, not shown on the article). */
  aiAssisted: boolean;
  /** Exchange tickers the post is about, e.g. ASX:BHP. Used in structured data. */
  tickers: string[];
  image?: PostImage;
  blocks: string[];
  sources: { label: string; url: string }[];
};

export const POST_LABEL: Record<Post["tag"], string> = { weekly: "The Weekly Beacon", stocks: "Stocks", mining: "Mining and Minerals", tech: "Technology" };

const POSTS_DIR = path.join(process.cwd(), "content", "posts");
const PUBLIC_DIR = path.join(process.cwd(), "public");
const isProd = process.env.NODE_ENV === "production";

/** Markdown to article blocks. A quote (`> ...`) becomes the highlighted "The number" box. */
const md = new Marked({
  gfm: true,
  renderer: {
    blockquote({ tokens }: Tokens.Blockquote) {
      const inner = this.parser.parse(tokens).trim();
      const single = /^<p>([\s\S]*)<\/p>$/.exec(inner);
      return `<div class="callout">${single && !single[1].includes("<p>") ? single[1] : inner}</div>`;
    },
  },
});

function toBlocks(body: string): string[] {
  const tokens = md.lexer(body);
  return tokens
    .filter((t) => t.type !== "space")
    .map((t) => md.parser(Object.assign([t], { links: tokens.links })).trim())
    .filter(Boolean);
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());
const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s-]+/g, "-");
const TAGS = Object.keys(POST_LABEL) as Post["tag"][];
const toList = (v: unknown) => (Array.isArray(v) ? v : str(v).split(",")).map(str).filter(Boolean);
const toIso = (v: unknown) => {
  if (!v) return undefined;
  const d = v instanceof Date ? v : new Date(str(v));
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};

function readImage(photo: Record<string, unknown> | undefined, file: string): PostImage | undefined {
  const src = str(photo?.image);
  if (!src) return undefined;
  try {
    const { width, height } = imageSize(fs.readFileSync(path.join(PUBLIC_DIR, decodeURI(src))));
    if (!width || !height) throw new Error("no size");
    return { src, width, height, alt: str(photo?.alt), caption: photoCaption(str(photo?.caption)), credit: str(photo?.credit), creditUrl: str(photo?.credit_url), license: str(photo?.license), licenseUrl: str(photo?.license_url) };
  } catch {
    console.warn(`[posts] ${file}: photo ${src} not found in public/, showing the post without it`);
    return undefined;
  }
}

function readPost(file: string): Post | null {
  try {
    const { data, content } = matter(fs.readFileSync(path.join(POSTS_DIR, file), "utf8"));
    const title = str(data.title);
    const date = data.date instanceof Date ? data.date : new Date(str(data.date));
    if (!title || Number.isNaN(date.getTime())) throw new Error("needs a title and a date");
    const tag = TAGS.includes(data.desk) ? (data.desk as Post["tag"]) : "weekly";
    const sources = (Array.isArray(data.sources) ? data.sources : [])
      .map((s: Record<string, unknown>) => ({ label: str(s?.label) || str(s?.url), url: str(s?.url) }))
      .filter((s: { url: string }) => s.url);
    return {
      slug: slugify(str(data.slug) || title),
      title,
      preview: str(data.preview),
      tag,
      date: date.toISOString(),
      updated: toIso(data.updated),
      draft: data.draft === true,
      keywords: toList(data.keywords),
      disclosure: str(data.disclosure) || undefined,
      kind: data.kind === "news" ? "news" : "explainer",
      via: str(data.via?.url) ? { label: str(data.via?.label) || str(data.via?.url), url: str(data.via?.url), official: data.via?.official === true } : undefined,
      aiAssisted: data.ai_assisted === true,
      tickers: toList(data.tickers).map((t) => t.toUpperCase()),
      image: readImage(data.photo, file),
      blocks: toBlocks(content),
      sources,
    };
  } catch (e) {
    console.error(`[posts] skipped ${file}: ${(e as Error).message}`);
    return null;
  }
}

let cache: Post[] | null = null;

/** Every post file, newest first, drafts and future posts included. */
function loadAll(): Post[] {
  if (cache && isProd) return cache;
  const files = fs.existsSync(POSTS_DIR) ? fs.readdirSync(POSTS_DIR).filter((f) => f.endsWith(".md")) : [];
  const seen = new Set<string>();
  const posts = files.map(readPost).filter((p): p is Post => {
    if (!p) return false;
    if (seen.has(p.slug)) { console.error(`[posts] two posts share the slug "${p.slug}"; only the first is used`); return false; }
    seen.add(p.slug);
    return true;
  });
  posts.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  cache = posts;
  return posts;
}

/** Not published yet: a draft, or dated in the future. */
export const isUnpublished = (p: Post, now = Date.now()) => p.draft || Date.parse(p.date) > now;

/** Posts the public can see. In production drafts and future-dated posts are hidden; `next dev` shows them all. */
export function allPosts(): Post[] {
  const now = Date.now();
  return loadAll().filter((p) => !isProd || !isUnpublished(p, now));
}

export const postBySlug = (slug: string) => allPosts().find((p) => p.slug === slug);

/** Any post by slug, drafts and future posts included. Only for the key-protected /preview page. */
export const anyPostBySlug = (slug: string) => loadAll().find((p) => p.slug === slug);

/** Every slug and every "via" (first reported by) URL, drafts included, so the news robot never repeats a story or a slug. */
export function postIndex() {
  const all = loadAll();
  return { slugs: all.map((p) => p.slug), viaUrls: all.flatMap((p) => (p.via ? [p.via.url] : [])) };
}
