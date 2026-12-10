// Dry run with REAL Claude calls on today's MINING.COM stories: same Code-node logic as n8n, but
// nothing is published (no image, no GitHub, no Sheet). Articles and research briefs are written to
// ./.dry-run/ to read. Costs a few cents with Haiku.
//
//   ant auth login        (or set ANTHROPIC_API_KEY)
//   node test-run.mjs [--max 3] [--model claude-haiku-5-5]
import fs from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { out, runCode, set, toDataForSeo } from "./sim.mjs";
import { sumUsage, parseRss } from "./lib.mjs";

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
const MAX = Number(arg("max", 3));
const MODEL = arg("model", "");
const dir = new URL("./.dry-run/", import.meta.url);
fs.mkdirSync(dir, { recursive: true });

const client = new Anthropic();
async function claude(request) {
  try {
    return await client.messages.create(request, { timeout: 300_000 });
  } catch (e) {
    if (e instanceof Anthropic.APIError) return { type: "error", error: { status: e.status, message: e.message } };
    throw e;
  }
}
async function claudeEach(name, input) {
  const items = [];
  for (const it of input) items.push({ json: await claude(it.json.request), pid: it.pid });
  return set(name, items);
}

const UA = "Mozilla/5.0 (compatible; MarketBeaconBot/1.0; +https://www.marketbeaconreport.com)";
await runCode("Config", [{ json: {}, pid: 0 }]);
const cfg = out["Config"][0].json;
cfg.MAX_ARTICLES = MAX;
if (MODEL) for (const k of ["MODEL_SELECT", "MODEL_RESEARCH", "MODEL_WRITE", "MODEL_CHECK"]) cfg[k] = MODEL;
// Story list: the real DataForSEO search when DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD are set, otherwise
// the MINING.COM feed reshaped like a DataForSEO answer (works from a home connection, not from servers).
let search;
if (process.env.DATAFORSEO_LOGIN && process.env.DATAFORSEO_PASSWORD) {
  const auth = Buffer.from(`${process.env.DATAFORSEO_LOGIN}:${process.env.DATAFORSEO_PASSWORD}`).toString("base64");
  const p = (await import("./sim.mjs")).nodeParams("DataForSEO: Google News");
  search = await (await fetch("https://api.dataforseo.com/v3/serp/google/news/live/advanced", {
    method: "POST", headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify([{ keyword: p.keyword, location_name: p.location_name, language_name: p.language_name, depth: p.depth, search_param: p.search_param }]),
  })).json();
} else {
  search = toDataForSeo(parseRss(await (await fetch("https://www.mining.com/feed/", { headers: { "User-Agent": UA } })).text()));
}
set("DataForSEO: Google News", [{ json: search, pid: 0 }]);
set("Our recent posts", [{ json: await (await fetch(`${cfg.SITE}/api/posts/recent`)).json(), pid: 0 }]);
set("Read log", [{ json: {}, pid: 0 }]);
const found = await runCode("Find new stories", out["Read log"]);
if (!found.length) { console.log("No new stories in the feed."); process.exit(0); }
console.log(`${found[0].json.candidates.length} candidate stories; asking Claude to pick up to ${MAX}...`);

await claudeEach("Claude: pick stories", found);
const notSel = await runCode("Not-selected rows", out["Claude: pick stories"]);
const picks = await runCode("Stories to write", out["Claude: pick stories"]);
for (const p of picks) console.log(`  PICK  ${p.json.story.title}\n        angle: ${p.json.story.angle}`);
for (const r of notSel.slice(0, 8)) console.log(`  skip  ${r.json.source_title}: ${r.json.reason}`);

console.log("Researching (web search + fetch)...");
await claudeEach("Claude: research", picks);
const cont = await runCode("Research: continue if paused", out["Claude: research"]);
// n8n sends a tiny no-op request when nothing was paused; skip that here.
const resumed = [];
for (const it of cont) resumed.push({ json: it.json.resumed ? await claude(it.json.request) : { type: "message", model: "claude-haiku-5-5", stop_reason: "end_turn", content: [], usage: null }, pid: it.pid });
set("Claude: research (resume)", resumed);
const briefs = await runCode("Research brief", out["Claude: research (resume)"]);
const rows = [];
for (const b of briefs) {
  const r = b.json.research;
  fs.writeFileSync(new URL(`brief-${b.pid}.txt`, dir), `${b.json.story.title}\n${b.json.story.url}\n\n${r.brief}\n\nURLs found:\n${r.urls.join("\n")}\n`);
  console.log(`  ${r.verdict.padEnd(12)} ${b.json.story.title} (${r.searches} searches, US$${b.json.usage.cost.toFixed(4)})${r.verdict === "VERIFIED" ? "" : " - " + r.reason}`);
  if (r.verdict !== "VERIFIED") rows.push({ title: b.json.story.title, status: "skipped", cost: b.json.usage.cost, note: r.reason });
}
const verified = briefs.filter((b) => b.json.research.verdict === "VERIFIED");
set("Verified?", verified);
if (verified.length) {
  console.log("Writing and fact-checking...");
  await claudeEach("Claude: write", await runCode("Build article request", verified));
  const checked = await runCode("Check article", out["Claude: write"]);
  for (const c of checked.filter((c) => c.json.failed)) rows.push({ title: c.json.story.title, status: "failed", cost: c.json.usage.cost, note: c.json.failed });
  const ok = checked.filter((c) => !c.json.failed);
  set("Article written?", ok);
  await claudeEach("Claude: fact-check", ok);
  const applied = await runCode("Apply fact-check", out["Claude: fact-check"]);
  set("Image to file", applied.map((it) => ({ json: {}, binary: {}, pid: it.pid })));
  set("GitHub: upload image", await runCode("Attach image path", out["Image to file"]));
  for (const p of await runCode("Build post file", out["GitHub: upload image"])) {
    const j = p.json;
    const file = j.postPath.split("/").pop();
    fs.writeFileSync(new URL(file, dir), j.markdown);
    rows.push({ title: j.article.title, status: j.draft ? "draft" : "publish", cost: j.usage.cost, note: `fact-check ${j.factcheck}; ${j.reviewNote || "no issues"}`, file });
  }
}
const selectCost = sumUsage([out["Claude: pick stories"][0].json]).cost;
const total = rows.reduce((s, r) => s + r.cost, 0) + selectCost;
console.log("\nRESULTS");
for (const r of rows) console.log(`  [${r.status}] ${r.title}\n     US$${r.cost.toFixed(4)} | ${r.note}${r.file ? `\n     .dry-run/${r.file}` : ""}`);
console.log(`\nTotal Claude cost: US$${total.toFixed(4)} (selection US$${selectCost.toFixed(4)})`);
