// Runs the generated n8n files from start to finish with made-up answers (no internet, no cost): node test-workflow.mjs
import assert from "node:assert/strict";
import { runWorkflow } from "./sim.mjs";
import { DESKS } from "./desks.mjs";

const matter = (await import("../../node_modules/gray-matter/index.js")).default;
const COLUMNS = ["date_seen", "canonical_url", "source_title", "status", "reason", "our_title", "post_path", "link", "preview_url", "admin_url", "primary_source", "searches", "input_tokens", "output_tokens", "cost_usd", "run_id"];
const NOW = Date.parse("2026-12-22T11:00:00Z");
const usage = { input_tokens: 5000, output_tokens: 1000 };
const msg = (text) => ({ type: "message", model: "claude-haiku-5-5", stop_reason: "end_turn", usage, content: [{ type: "text", text }] });
const SIC = { stocks: 6021, tech: 7372 };
const NAMES = ["ALPHA CORP", "BETA INC", "GAMMA PLC", "DELTA CO"];
const filler = "The company described the background of the decision and the steps that follow for customers, staff and suppliers. ".repeat(8);

function web(desk, { secDown = false, allDown = false, quiet = false } = {}) {
  return async (node, { url, headers }) => {
    if (node === "Our recent posts") return JSON.stringify({ posts: [], slugs: ["taken"], via_urls: [] });
    if (allDown) throw new Error("403");
    if (url.includes("sec.gov")) {
      assert.equal(headers["User-Agent"], "Market Beacon Report test@example.com", "the SEC gets the contact address");
      if (secDown) throw new Error("403 - Forbidden");
      if (url.endsWith("company_tickers_exchange.json")) return JSON.stringify({ fields: ["cik", "name", "ticker", "exchange"], data: NAMES.map((n, i) => [i + 1, n, n.slice(0, 3), "NYSE"]) });
      if (url.includes("daily-index")) {
        if (!url.includes("20261221")) throw new Error("403"); // holiday or weekend
        return quiet ? "Form Type" : NAMES.map((n, i) => `8-K   ${n}    ${i + 1}   20261221    edgar/data/${i + 1}/000-26-${i + 1}.txt`).join("\n");
      }
      const no = /(\d)-index\.htm$/.exec(url);
      if (no) return `Accepted 2026-12-21 08:06:14 Item 2.02: Results <table><tr><td>2</td><td>EX-99.1</td><td><a href="/Archives/r${no[1]}.htm">r</a></td><td>EX-99.1</td><td>999</td></tr></table> SIC : ${SIC[desk]} X`;
      const r = /\/r(\d)\.htm$/.exec(url);
      if (r) return `<p>${NAMES[r[1] - 1]} reports first quarter fiscal 2027 results</p><p>Revenue was $${r[1]},250 million, up 1${r[1]}.5%.</p><p>${filler}</p>`;
      return "";
    }
    assert.ok(!JSON.stringify(headers).includes("test@example.com"), "nobody else gets the contact address");
    if (url === DESKS[desk].feeds[1].url) throw new Error("timeout");
    if (quiet) return "<rss><item><title>Old</title><link>https://x.com/old</link><pubDate>Mon, 7 Dec 2026 10:00:00 GMT</pubDate></item></rss>";
    return `<rss><item><title>Interest rate news from ${url.replace(/\W+/g, " ")}</title><link>${url}/story</link><pubDate>Mon, 21 Dec 2026 15:00:00 GMT</pubDate></item></rss>`;
  };
}

const article = (n, figure) => JSON.stringify({
  title: `Company number ${"abcd"[n - 1]} lifts first-quarter revenue by double digits`, preview: "Revenue rose.",
  body_markdown: `Our own opening line about sales of ${figure}.\n\n## Why it matters for investors\n\nWords.\n\n> **The number:** ${figure}, the revenue.\n\n## What we're watching\n\n- **Orders:** next.`,
  keywords: ["a"], tickers: ["NYSE:ZZZZ"], sources: [{ label: "Made up", url: "https://made.up/x" }], image_brief: "a port",
});

function services(node, j, i, { evaluate, parameters }) {
  if (node === "Read log") return {};
  if (node === "Claude: choose") return msg(JSON.stringify({ picks: [{ number: 2, angle: "x" }, { number: 1, angle: "x" }, { number: 4, angle: "x" }, { number: 3, angle: "x" }, { number: 99, angle: "x" }, { number: 2, angle: "again" }] }));
  if (node === "Claude: facts") return msg(i === 3 ? "VERDICT: INSUFFICIENT - too short" : `STORY: x\nFACTS:\n- y\nVERDICT: VERIFIED - read it`);
  if (node.includes("resume")) return msg("OK");
  if (node === "Claude: write") { // stories arrive as 2, 1, 4; number 1 gets an invented figure
    const n = [2, 1, 4][i];
    return msg(article(n, n === 1 ? "US$9.99 billion" : `US$${n}.25 billion`));
  }
  if (node === "OpenAI: image") return { data: [{ b64_json: "AAAA" }] };
  if (node === "GitHub: upload image") { assert.match(evaluate(parameters.url), /contents\/public\/images\/posts\/company-number-/); return { content: {} }; }
  if (node === "GitHub: create post") return { path: evaluate(parameters.filePath) };
  if (node.startsWith("Log:")) return Object.fromEntries(Object.entries(parameters.columns.value).map(([k, v]) => [k, evaluate(v)]));
  return j;
}

for (const desk of ["stocks", "tech"]) {
  const file = `./n8n-${desk}-news.json`;
  const config = { SEC_CONTACT: "test@example.com", PREVIEW_KEY: "k", NOTIFY_EMAIL: "n@example.com", MAX_ARTICLES: 2, BACKUP_STORIES: 2 };
  const memory = {};
  const { out } = await runWorkflow(file, { now: NOW, config, memory, http: web(desk), fake: services });
  const cand = out["Build candidates"][0].json;
  assert.equal(cand.candidates.filter((c) => c.kind === "sec").length, 4, "four similar results headlines are four stories");
  assert.deepEqual(cand.problems, [`${DESKS[desk].feeds[1].label} feed did not open`], "a broken feed is reported and does not stop the run");
  assert.deepEqual(out["Read choice"].map((x) => x.json.story.company), ["Beta", "Alpha", "Delta", "Gamma"]);
  assert.match(out["No-facts rows"][0].json.reason, /^not enough facts/);
  assert.match(out["Write-failed rows"][0].json.reason, /figures not found in the source: 9\.99 billion/);
  assert.deepEqual(out["Build post file"].map((x) => x.json.story.company), ["Beta", "Delta"], "the backup replaces the failed story, best first");
  const { data, content } = matter(out["Build post file"][0].json.markdown);
  assert.equal(data.desk, desk);
  assert.equal(data.kind, "news");
  assert.equal(data.draft, true, "starts as a draft");
  assert.deepEqual(data.via, { label: "Beta", url: "https://www.sec.gov/Archives/r2.htm", official: true });
  assert.deepEqual(data.tickers, ["NYSE:BET"], "invented ticker dropped, SEC ticker added");
  assert.deepEqual(data.sources.map((s) => s.url), ["https://www.sec.gov/Archives/r2.htm"], "invented source replaced by the official one");
  assert.ok(content.includes("The number:"));
  assert.deepEqual(Object.keys(out["Log: written"][0].json), COLUMNS);
  assert.ok(Object.values(out["Log: written"][0].json).every((v) => v !== undefined));
  const mail = out["Run summary"][0].json;
  assert.match(mail.subject, new RegExp(`^Market Beacon ${DESKS[desk].name} news: 2 written \\(2 to approve\\), 2 skipped$`));
  assert.match(mail.html, /feed did not open/);
  assert.equal(memory.secDay, "20261221");

  // The next day is a holiday without a new list: the same filings are not used again.
  const again = await runWorkflow(file, { now: NOW, config, memory, http: web(desk), fake: (n, ...a) => (n === "Claude: choose" ? msg('{"picks":[]}') : services(n, ...a)) });
  assert.equal(again.out["Build candidates"][0].json.candidates.filter((c) => c.kind === "sec").length, 0);
  assert.equal(again.out["Claude: facts"], undefined, "no good story: nothing is written");
  // Quiet day: stops without an error and without calling Claude.
  const quiet = await runWorkflow(file, { now: NOW, config, http: web(desk, { quiet: true }), fake: services });
  assert.equal(quiet.out["Claude: choose"], undefined);
  // SEC blocked: the feeds still work, and the email says what is wrong.
  const noSec = await runWorkflow(file, { now: NOW, config, http: web(desk, { secDown: true }), fake: (n, ...a) => (n === "Claude: choose" ? msg('{"picks":[]}') : services(n, ...a)) });
  assert.match(noSec.out["Build candidates"][0].json.problems[0], /no SEC daily list/);
  // SEC blocked on a day without feed news: an error, not a silent stop.
  await assert.rejects(runWorkflow(file, { now: NOW, config, memory: {}, http: web(desk, { secDown: true, quiet: true }), fake: services }), /SEC may be refusing/);
  // Everything blocked, or no contact address: a clear error (the error alert emails it).
  await assert.rejects(runWorkflow(file, { now: NOW, config, http: web(desk, { allDown: true }), fake: services }), /No news source could be opened/);
  await assert.rejects(runWorkflow(file, { now: NOW, config: {}, http: web(desk), fake: services }), /SEC_CONTACT/);
  console.log(`${desk}: full run, holiday, quiet day, SEC blocked and all blocked: passed`);
}
