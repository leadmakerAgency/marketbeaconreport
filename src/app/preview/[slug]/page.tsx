import type { Metadata } from "next";
import { timingSafeEqual } from "node:crypto";
import { notFound } from "next/navigation";
import { anyPostBySlug } from "@/lib/posts";
import { PostPage } from "@/components/PostPage";

// Private preview of any post, drafts included: /preview/<slug>?key=<PREVIEW_KEY>.
// Used to review robot-written drafts before they are approved in /admin. Without the right key it is a 404.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Draft preview", robots: { index: false, follow: false } };

function keyOk(given: string | undefined) {
  const want = process.env.PREVIEW_KEY ?? "";
  if (want.length < 16 || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function PreviewPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ key?: string | string[] }> }) {
  const [{ slug }, { key }] = await Promise.all([params, searchParams]);
  if (!keyOk(Array.isArray(key) ? key[0] : key)) notFound();
  const post = anyPostBySlug(slug);
  if (!post) notFound();
  return <PostPage post={post} preview />;
}
