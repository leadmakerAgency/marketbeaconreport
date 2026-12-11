// Runs the generated n8n workflow's Code nodes in order, with the real MINING.COM feed and fake
// Claude/OpenAI/GitHub/Sheets responses, to catch wiring and runtime errors before importing into n8n.
// No API calls, no cost: node test-workflow.mjs
import fs from "node:fs";
import assert from "node:assert/strict";

import { out, staticData, runCode, set, httpEach, toDataForSeo } from "./sim.mjs";
import { parseRss } from "./lib.mjs";

// ---- fake services ----
const usage = (i, o, s = 0) => ({ input_tokens: i, output_tokens: o, server_tool_use: { web_search_requests: s } });
const msg = (text, extra = {}) => ({ type: "message", model: "claude-haiku-5-5", stop_reason: "end_turn", usage: usage(4000, 800), content: [{ type: "thinking", thinking: "" }, { type: "text", text }], ...extra });

// ---- run ----
const UA = "Mozilla/5.0 (compatible; MarketBeaconBot/1.0)";
const feed = await (await fetch("https://www.mining.com/feed/", { headers: { "User-Agent": UA } })).text();
const recent = await (await fetch("https://www.marketbeaconreport.com/api/posts/recent")).json();

await runCode("Config", [{ json: {}, pid: 0 }]);
out["Config"][0].json.PREVIEW_KEY = "test-key";
out["Config"][0].json.LOOKBACK_HOURS = 24 * 7;
set("DataForSEO: Google News", [{ json: toDataForSeo(parseRss(feed)), pid: 0 }]);
set("Our recent posts", [{ json: recent, pid: 0 }]);
set("Read log", [{ json: { canonical_url: "https://www.mining.com/already-logged/" }, pid: 0 }]);
const found = await runCode("Find new stories", out["Read log"]);
assert.equal(found.length, 5, "newest 3 plus 2 backups");
const dates = found.map((f) => Date.parse(f.json.story.published));
assert.deepEqual(dates, [...dates].sort((x, y) => y - x), "newest first");
assert.equal(found[0].json.request.tools[0].type, "web_fetch_20260318");
assert.ok(found[0].json.request.messages[0].content.includes(found[0].json.story.url), "article URL given to Claude");
console.log(`stories tried: ${found.length}`);
const picks = found.slice(0, 2);
const [a] = picks.map((p) => p.json.story);

// Story A: paused once, then verified. Story B: insufficient.
const primary = "https://www.example-company.com/news/release-1";
const brief = `STORY: Co A did X on 9 December 2026.\nPRIMARY SOURCE: ${primary} | Co A release | 2026-12-09\nFACTS:\n- Co A raised C$10 million [${primary}]\nCONTEXT:\n- c [${primary}]\nTICKERS: TSX:ABC\nSOURCES:\n- Co A release, 9 Dec 2026 | ${primary}\nVERDICT: VERIFIED - release opened`;
httpEach("Claude: research", picks, (it) => it.pid === 0
  ? { type: "message", model: "claude-haiku-5-5", stop_reason: "pause_turn", usage: usage(20000, 1000, 2), container: { id: "ctr_1" }, content: [{ type: "server_tool_use", id: "s1", name: "web_search", input: { query: "q" } }, { type: "web_search_tool_result", tool_use_id: "s1", content: [{ type: "web_search_result", url: primary, title: "t" }] }] }
  : msg("STORY: y\nVERDICT: INSUFFICIENT - no primary source found"));
const cont = await runCode("Research: continue if paused", out["Claude: research"]);
assert.equal(cont[0].json.resumed, true);
assert.equal(cont[0].json.request.container, "ctr_1");
assert.equal(cont[1].json.resumed, false);
httpEach("Claude: research (resume)", cont, (it) => it.pid === 0 ? msg(brief, { usage: usage(30000, 2000, 1) }) : msg("OK"));
const briefs = await runCode("Research brief", out["Claude: research (resume)"]);
assert.deepEqual(briefs.map((x) => x.json.research.verdict), ["VERIFIED", "INSUFFICIENT"]);
const verified = briefs.filter((x) => x.json.research.verdict === "VERIFIED");
set("Facts found?", verified);
await runCode("No-facts rows", briefs.filter((x) => x.json.research.verdict !== "VERIFIED"));

const wr = await runCode("Build article request", verified);
assert.ok(wr[0].json.request.messages[0].content.includes("RESEARCH BRIEF"));
assert.ok(!wr[0].json.request.messages[0].content.includes(a.text.slice(0, 80)), "writer never sees the tip text");
const body = `Co A raised C$10 million on 9 December — its first raise this year.\n\nMore of our own words about the raise and what it funds.\n\n## Why it matters\n\nA paragraph.\n\n> **The number:** C$10 million, the size of the raise.\n\n## What we're watching\n\n- **Drilling:** results.\n- **Cash:** runway.\n- **Permits:** timing.`;
httpEach("Claude: write", wr, () => msg(JSON.stringify({ title: "Co A raises C$10 million to fund drilling at its flagship project", preview: "Co A raised C$10 million on 9 December.", body_markdown: body, keywords: ["co a financing"], tickers: ["TSX:ABC"], sources: [{ label: "Co A release", url: primary }, { label: "Made up", url: "https://made.up/x" }], image_brief: "a drill rig on a snowy exploration camp" })));
const checked = await runCode("Check article", out["Claude: write"]);
assert.equal(checked[0].json.failed, "");
assert.deepEqual(checked[0].json.article.sources.map((s) => s.url), [primary]);
set("Article written?", checked);
// Keep newest: of several written articles, only the newest MAX_ARTICLES go on.
const older = { ...checked[0].json, story: { ...checked[0].json.story, published: "2000-01-01T00:00:00Z", title: "old" } };
const many = [{ json: older, pid: 0 }, ...checked, { json: older, pid: 0 }, { json: older, pid: 0 }];
const kept = await runCode("Keep newest", many);
assert.equal(kept.length, 3);
assert.equal(kept[0].json.story.title, checked[0].json.story.title, "newest first");
const applied = await runCode("Prepare post", kept.slice(0, 1));
const ap = applied[0].json;
console.log(`draft=${ap.draft} slug=${ap.slug} note="${ap.reviewNote}"`);
assert.ok(ap.postPath.startsWith("content/posts/") && ap.imagePath.startsWith("public/images/posts/"));
assert.ok(ap.links.preview.includes("key=test-key"));
httpEach("OpenAI: image", applied, () => ({ data: [{ b64_json: "AAAA" }] }));
const att = await runCode("Attach image path", out["OpenAI: image"]);
assert.equal(att[0].json.imageB64, "AAAA", "image data carried to the GitHub upload");

set("GitHub: upload image", att);
const built = await runCode("Build post file", out["GitHub: upload image"]);
const md = built[0].json.markdown;
assert.ok(!("imageB64" in built[0].json), "image data not carried past the upload");
fs.writeFileSync(new URL("./.test-workflow-post.md", import.meta.url), md);
set("GitHub: create post", built);
const logs = await runCode("Log row", out["GitHub: create post"]);
set("Log: written", logs);
const sum = await runCode("Run summary", logs);
console.log("summary subject:", sum[0].json.subject);
assert.ok(staticData.global.seen.length > 0, "workflow memory updated");

// The post file must parse and render with the site's own parser.
const matter = (await import("../../node_modules/gray-matter/index.js")).default;
const fm = matter(md);
assert.equal(fm.data.kind, "news");
assert.equal(fm.data.via.label, "MINING.COM");
assert.equal(fm.data.draft, false, "publishes live");
assert.ok(fm.content.includes("> **The number:**") && !fm.content.includes("—"));
console.log("workflow simulation passed");

// Every log node maps every sheet column to the field of the same name, and the row builders send exactly those fields.
{
  const { nodeParams: np } = await import("./sim.mjs");
  const cols = ["date_seen", "canonical_url", "source_title", "status", "reason", "our_title", "post_path", "link", "preview_url", "admin_url", "primary_source", "searches", "input_tokens", "output_tokens", "cost_usd", "run_id"];
  for (const n of ["Log: no facts", "Log: write failed", "Log: written"]) {
    const c = np(n).columns;
    assert.equal(c.mappingMode, "defineBelow", n);
    assert.deepEqual(Object.keys(c.value), cols, n);
    for (const k of cols) assert.equal(c.value[k], `={{ $json.${k} }}`, `${n} ${k}`);
  }
  assert.deepEqual(Object.keys(logs[0].json), cols, "written row has exactly the sheet columns");
  console.log("log column mapping checked");
}

// An article that copies the page Claude read is marked failed (the next story is used instead).
{
  const { fetchedText } = await import("./lib.mjs");
  const page = "Co A said on Tuesday that it had raised ten million Canadian dollars through a private placement to fund drilling at its flagship gold project in northern Quebec this winter.";
  const resp = { content: [{ type: "web_fetch_tool_result", content: { type: "web_fetch_result", url: "https://www.mining.com/x/", content: { type: "document", source: { type: "text", data: page } } } }] };
  assert.equal(fetchedText([resp]), page, "fetched page text captured");
  const prev = out["Build article request"][0];
  set("Build article request", [{ json: { ...prev.json, research: { ...prev.json.research, sourceText: page } }, pid: 0 }]);
  const copyBody = `${page}\n\n## Why it matters\n\n${page}\n\n> **The number:** C$10 million.\n\n## What we're watching\n\n- **Drilling:** results.`;
  httpEach("Claude: write", [{ pid: 0 }], () => msg(JSON.stringify({ title: "Co A raises money", preview: "p", body_markdown: copyBody, keywords: [], tickers: [], sources: [], image_brief: "x" })));
  const bad = await runCode("Check article", out["Claude: write"]);
  assert.ok(bad[0].json.failed.startsWith("wording too close"), bad[0].json.failed);
  console.log("copied-wording check passed");
}
