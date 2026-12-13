// Offline checks of lib.mjs (no API calls, no cost): node test-logic.mjs [feed.xml]
// Without a file it downloads the live MINING.COM feed.
import fs from "node:fs";
import assert from "node:assert/strict";
import * as L from "./lib.mjs";

const UA = "Mozilla/5.0 (compatible; MarketBeaconBot/1.0; +https://www.marketbeaconreport.com)";
const xml = process.argv[2] ? fs.readFileSync(process.argv[2], "utf8") : await (await fetch("https://www.mining.com/feed/", { headers: { "User-Agent": UA } })).text();

// Feed parsing
const items = L.parseRss(xml);
assert.ok(items.length > 10, "feed has items");
for (const it of items) {
  assert.ok(it.title && it.url.startsWith("https://"), "title and url");
  assert.ok(it.published, `date for ${it.url}`);
  assert.ok(!/<[a-z]/i.test(it.text), "text has no HTML");
}
console.log(`parsed ${items.length} items; newest: ${items[0].published} ${items[0].title}`);
console.log(`sample text: ${items[0].text.slice(0, 160)}...`);

// URL handling
assert.equal(L.canonicalUrl("http://mining.com/bhp-averts-strike-2/?utm=x"), "https://www.mining.com/bhp-averts-strike/");
assert.equal(L.canonicalUrl("https://www.mining.com/bhp-averts-strike/"), "https://www.mining.com/bhp-averts-strike/");
assert.equal(L.slugify("BHP’s Spence deal: C$455 million — what’s next?"), "bhps-spence-deal-c455-million-whats-next");
assert.equal(L.uniqueSlug("a", ["a", "a-2"]), "a-3");
assert.ok(L.similarTitles("BHP averts strike at world's biggest copper mine", "BHP averts strike at the world’s biggest copper mine"));
assert.ok(!L.similarTitles("BHP averts strike at Escondida", "Gold price hits record"));

// Candidates
const now = Date.parse(items[0].published) + 3600e3;
const all = L.pickCandidates(items, { now, lookbackHours: 30 });
const seenFirst = L.pickCandidates(items, { now, lookbackHours: 30, seenUrls: [all[0]?.url].filter(Boolean) });
assert.equal(seenFirst.length, all.length - 1, "seen URL removed");
console.log(`candidates in last 30h: ${all.length}`);
for (const c of all) console.log(`  - ${c.title} (${c.words} words; ${c.categories.join(", ")})`);

// Originality
const src = items[0].text;
const copied = src.split(/\s+/).slice(20, 60).join(" ");
assert.equal(L.originality(`Intro sentence here. ${copied}. More of our own words follow.`, src).ok, false, "copy detected");
assert.equal(L.originality(`"${copied}" said the company.`, src).copiedRuns.length, 0, "quoted text ignored");
assert.equal(L.originality("BHP signed a three-year wage agreement with the union at its Spence copper operation in northern Chile on 10 December.", src).ok, true);

// Research collection
const fakeResearch = [{ model: "claude-haiku-5-5", stop_reason: "end_turn", usage: { input_tokens: 30000, output_tokens: 3000, server_tool_use: { web_search_requests: 3 } }, content: [
  { type: "web_search_tool_result", content: [{ url: "https://www.bhp.com/news/media-centre/releases/2026/12/spence" }, { url: "https://www.reuters.com/x" }] },
  { type: "text", text: "STORY: x\nPRIMARY SOURCE: https://www.bhp.com/news/media-centre/releases/2026/12/spence | BHP media release | 2026-12-10\nFACTS:\n- a [u]\nSOURCES:\n- BHP release | https://www.bhp.com/news/media-centre/releases/2026/12/spence\nVERDICT: VERIFIED - primary source opened" },
] }];
const r = L.collectResearch(fakeResearch);
assert.equal(r.verdict, "VERIFIED");
assert.equal(r.searches, 3);
assert.equal(r.primaryUrl, "https://www.bhp.com/news/media-centre/releases/2026/12/spence");
assert.equal(L.collectResearch([{ ...fakeResearch[0], stop_reason: "pause_turn" }]).verdict, "INSUFFICIENT");

// Sources are limited to what research found
const article = { title: "BHP agrees three-year wage deal at Spence copper mine in Chile", preview: "p", body_markdown: "# H1\nBody — text.\n\n> **The number:** 3 years.\n\n## What we're watching\n- x\n\n## Sources\n- y", keywords: ["bhp spence"], tickers: ["asx:bhp", "bad ticker"], sources: [{ label: "BHP", url: "https://www.bhp.com/news/media-centre/releases/2026/12/spence/" }, { label: "Invented", url: "https://example.com/made-up" }, { label: "Tip", url: "https://www.mining.com/x/" }], image_brief: "open-pit copper mine" };
const sources = L.checkedSources(article, r);
assert.deepEqual(sources.map((s) => s.label), ["BHP"], "invented and mining.com sources dropped");
assert.deepEqual(L.normalizeTickers(article.tickers), ["ASX:BHP"]);

// Post file
const md = L.buildPost({ article: { ...article, sources, tickers: ["ASX:BHP"] }, story: { url: "https://www.mining.com/x/" }, slug: "bhp-spence", date: "2026-12-10T19:00:00Z", draft: true, imagePath: "public/images/posts/bhp-spence-1.jpg", reviewNote: "fact-check: fixed 1" });
assert.ok(md.includes("draft: true") && md.includes("kind: news") && md.includes("ai_assisted: true") && md.includes("image: /images/posts/bhp-spence-1.jpg"));
assert.ok(!md.includes("# H1") && !md.includes("## Sources") && !md.includes("—"), "body cleaned");
fs.writeFileSync(new URL("./.test-post.md", import.meta.url), md);

// Cost
assert.equal(L.usageCost("claude-haiku-5-5", { input_tokens: 1e6, output_tokens: 1e6 }), 3); // long-prompt rate: 0.5 + 2.5
assert.equal(Math.round(L.usageCost("claude-haiku-5-5", { input_tokens: 50000, output_tokens: 10000, server_tool_use: { web_search_requests: 2 } }) * 1e6) / 1e6, 0.03);
// DataForSEO parsing (Google News live advanced shape, with nested top stories and other domains)
const dfs = { status_code: 20000, tasks: [{ status_code: 20000, result: [{ items: [
  { type: "news_search", title: "BHP secures labour deal at Chile&#8217;s Spence copper mine", url: "https://www.mining.com/bhp-spence/", snippet: "BHP said on Wednesday...", timestamp: "2026-12-10 16:23:31 +00:00" },
  { type: "top_stories", items: [{ type: "top_stories_element", title: "Gold hits record", url: "https://www.mining.com/gold-record/", time_published: "3 hours ago" }, { title: "Elsewhere", url: "https://www.reuters.com/x" }] },
] }] }] };
const dn = L.parseDataForSeoNews(dfs, { now: Date.parse("2026-12-10T20:00:00Z") });
assert.deepEqual(dn.map((d) => d.url), ["https://www.mining.com/bhp-spence/", "https://www.mining.com/gold-record/"]);
assert.equal(dn[0].published, "2026-12-10T16:23:31.000Z");
assert.equal(dn[0].title, "BHP secures labour deal at Chile\u2019s Spence copper mine");
assert.equal(dn[1].published, "2026-12-10T17:00:00.000Z");
assert.equal(L.parseDataForSeoNews({ json: dfs }).length, 2, "nested json accepted");
assert.throws(() => L.parseDataForSeoNews({ status_code: 40200, status_message: "Payment Required." }), /40200/);
assert.equal(L.pickCandidates(dn, { now: Date.parse("2026-12-10T20:00:00Z"), minWords: 0 }).length, 2);
// Sponsored stories are skipped, everything else is kept.
{
  const t = "2026-12-12T23:00:00Z", n = Date.parse("2026-12-13T00:00:00Z");
  const mk = (title, url) => ({ title, url, published: t, categories: [], author: "", text: "" });
  const got = L.pickCandidates([
    mk("Sponsored London Symposium video: Lahontan eyes late 2027 gold pour", "https://www.mining.com/joint-venture/sponsored-london-symposium-video-lahontan/"),
    mk("Gold pour planned for 2027", "https://www.mining.com/sponsored-content/gold-pour/"),
    mk("Op-Ed: Lithium has a double problem", "https://www.mining.com/web/op-ed-lithium/"),
    mk("Albemarle said to explore sale of China lithium refineries", "https://www.mining.com/web/albemarle-sale/"),
  ], { now: n, minWords: 0 });
  assert.deepEqual(got.map((g) => g.title), ["Op-Ed: Lithium has a double problem", "Albemarle said to explore sale of China lithium refineries"]);
}
console.log("all logic checks passed");
