// Builds the n8n workflows for the Stocks and Technology desks:
//   n8n-stocks-news.json, n8n-tech-news.json   the daily workflows
//   n8n-source-test.json                       one free run that shows which sources open from your n8n server
//   n8n-desk-news-errors.json                  emails you when one of them fails
// Usage: node build-workflow.mjs
//
// The publishing half (image, GitHub, log sheet, email) is copied from ../mining-news/n8n-mining-news.json,
// so all desks publish in exactly the same way.
import fs from "node:fs";
import crypto from "node:crypto";
import { DESKS } from "./desks.mjs";
import { SCHEMAS } from "../mining-news/schemas.mjs";

const read = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const write = (f, o) => fs.writeFileSync(new URL(f, import.meta.url), JSON.stringify(o, null, 2) + "\n");
// Fixed ids, so a rebuild only changes what really changed.
const idFor = (s) => { const h = crypto.createHash("sha256").update(s).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };

const mining = JSON.parse(read("../mining-news/n8n-mining-news.json"));
const END = "// ---- end of shared library ----";
const prompts = Object.fromEntries(["choose", "facts", "write"].map((k) => [k, read(`prompts/${k}.md`).trim()]));
prompts.image = read("../mining-news/prompts/image.md").trim();
const stripped = (f) => read(f).replace(/^import .*\n/gm, "").replace(/^export /gm, "");
const LIB = stripped("../mining-news/lib.mjs") + "\n" + stripped("desk-lib.mjs");
const HEAD = (desk) => `// ---- shared library: generated from automation/desk-news and automation/mining-news. Do not edit here, rebuild instead. ----
const PROMPTS = ${JSON.stringify(prompts)};
const SCHEMAS = ${JSON.stringify({ write: SCHEMAS.write })};
const DESK = ${JSON.stringify(desk)};
${LIB}
${END}

const settings = () => ({ ...$('Config').first().json, prompts: PROMPTS, schemas: SCHEMAS });
`;
const SAME = "const same = (n) => { try { return $(n).item.json; } catch (e) { return $(n).all()[$itemIndex].json; } };\n";
// The SEC contact line must come ready-made with each item. Built here with $('Config'), n8n 1.123 does not
// deliver it and the SEC answers 403 (tested in n8n on 29 December 2026).
const SEC_AGENT = "={{ $json.agent }}";
const WITH_AGENT = "const secItem = (json) => ({ json: { ...json, agent: 'Market Beacon Report ' + $('Config').first().json.SEC_CONTACT } });\n";
const SITE_AGENT = "MarketBeaconReport/1.0 (+https://www.marketbeaconreport.com)";

function builder(name) {
  const nodes = [], connections = {};
  const add = (n) => (nodes.push({ id: idFor(name + n.name), ...n }), n.name);
  const link = (from, to, output = 0) => {
    connections[from] ??= { main: [] };
    while (connections[from].main.length <= output) connections[from].main.push([]);
    connections[from].main[output].push({ node: to, type: "main", index: 0 });
  };
  const chain = (...names) => names.slice(1).forEach((n, i) => link(names[i], n));
  return { nodes, connections, add, link, chain };
}

// A web request per input item, answer kept as text. A source that fails does not stop the run.
const httpText = (name, position, agent, { size = 1, interval = 500, timeout = 60000 } = {}) => ({
  name, type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position,
  parameters: {
    url: "={{ $json.url }}", sendHeaders: true, headerParameters: { parameters: [{ name: "User-Agent", value: agent }] },
    options: { timeout, response: { response: { responseFormat: "text", outputPropertyName: "data" } }, batching: { batch: { batchSize: size, batchInterval: interval } } },
  },
  onError: "continueRegularOutput",
});

function deskWorkflow(desk) {
  const { nodes, connections, add, link, chain } = builder(desk.workflow);
  const X = (i) => i * 240;
  const lib = HEAD({ ...desk, cron: undefined });
  const code = (name, position, js, { each = false, withLib = true } = {}) =>
    add({ name, type: "n8n-nodes-base.code", typeVersion: 2, position, parameters: { ...(each ? { mode: "runOnceForEachItem" } : {}), jsCode: (withLib ? lib : "") + (js.includes("same(") ? SAME : "") + js.trim() } });
  // A node from the mining workflow, moved to its new place.
  const copy = (from, position, { name = from, edit = (n) => n } = {}) => {
    const n = structuredClone(mining.nodes.find((x) => x.name === from) ?? (() => { throw new Error("no mining node " + from); })());
    delete n.id;
    n.name = name; n.position = position;
    if (n.parameters.jsCode) {
      const js = n.parameters.jsCode.replace(/\r\n/g, "\n");
      const cut = js.indexOf(END);
      n.parameters.jsCode = ((cut < 0 ? "" : lib) + (cut < 0 ? js : js.slice(cut + END.length).trim())).replaceAll("Find new stories", "Read choice");
    }
    if (n.type.endsWith("googleSheets")) n.parameters.sheetName = { __rl: true, value: desk.logTab, mode: "name" };
    return add(edit(n));
  };

  // ---------------- A. Settings and what we already have ----------------
  const trigger = "Weekdays " + desk.cron.split(" ")[1].padStart(2, "0") + ":00 New York";
  add({ name: trigger, type: "n8n-nodes-base.scheduleTrigger", typeVersion: 1.2, position: [X(0), 0], parameters: { rule: { interval: [{ field: "cronExpression", expression: desk.cron }] } } });
  add({ name: "Run manually", type: "n8n-nodes-base.manualTrigger", typeVersion: 1, position: [X(0), 200], parameters: {} });
  code("Config", [X(1), 0], `
// ===== All settings for the ${desk.name} news robot. Change them here. =====
const settings = {
  SEC_CONTACT: "",        // REQUIRED: your email. The SEC wants to know who is reading; it is only sent to sec.gov
  PREVIEW_KEY: "",        // same value as PREVIEW_KEY in Vercel; makes the email preview links work
  NOTIFY_EMAIL: "",       // where the run summary goes
  DRAFT: true,            // true = save as drafts to approve in /admin; false = publish live straight away
  MAX_ARTICLES: 1,        // most articles per run (start with 1, later 3)
  BACKUP_STORIES: 2,      // extra stories written at the same time, used when a better one fails
  COMPANY_RANK_MAX: ${desk.companyRankMax},  // how far down the list of largest US-listed companies to look
  // Models (claude-haiku-5-5 is the cheapest; claude-sonnet-5-5 / claude-opus-5-5 write better)
  MODEL_CHOOSE: "claude-haiku-5-5",
  MODEL_FACTS: "claude-haiku-5-5",
  MODEL_WRITE: "claude-haiku-5-5",
  EFFORT_WRITE: "high",
  FETCH_MAX_TOKENS: 8000, // cap on each web page Claude opens
  SITE: "https://www.marketbeaconreport.com",
};
if (!/.+@.+/.test(settings.SEC_CONTACT)) throw new Error("Please fill in SEC_CONTACT (your email) in the Config node.");
return [{ json: { ...settings, agent: 'Market Beacon Report ' + settings.SEC_CONTACT } }];
`, { withLib: false });
  add({ ...httpText("SEC: company list", [X(2), 0], SEC_AGENT), retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 });
  nodes.at(-1).parameters.url = "https://www.sec.gov/files/company_tickers_exchange.json";
  copy("Our recent posts", [X(3), 0]);
  copy("Read log", [X(4), 0]);

  // ---------------- B. Find ----------------
  code("Feed list", [X(5), 0], `return DESK.feeds.map((f) => ({ json: f }));`);
  add(httpText("Official feeds", [X(6), 0], SITE_AGENT));
  code("SEC: days", [X(7), 0], WITH_AGENT + `return secDays().map(secItem);`);
  add(httpText("SEC: daily lists", [X(8), 0], SEC_AGENT));
  code("Shortlist filings", [X(9), 0], WITH_AGENT + `
// Only the newest list there is, and only once. Later nodes need at least one item, so an empty day passes a harmless link on.
const memory = $getWorkflowStaticData('global');
const days = $('SEC: days').all().map((d, i) => ({ ...d.json, text: bodyOf($('SEC: daily lists').all()[i]?.json) }));
const newest = days.find((d) => parseSecIndex(d.text).length);
const none = (why) => [secItem({ none: why, url: 'https://www.sec.gov/robots.txt' })];
if (!newest) return none(days.some((d) => d.text) ? '' : 'no SEC daily list could be read');
if (memory.secDay === newest.ymd) return none('');
const companies = companyMap($('SEC: company list').first().json);
if (!companies.size) return none('the SEC company list could not be read');
const list = shortlistFilings(parseSecIndex(newest.text), companies, { ...DESK, companyRankMax: settings().COMPANY_RANK_MAX || DESK.companyRankMax });
return list.length ? list.map(secItem) : none('');
`);
  add(httpText("SEC: filing pages", [X(10), 0], SEC_AGENT, { size: 5, interval: 1100 }));
  code("Pick press releases", [X(11), 0], WITH_AGENT + `
const filings = $('Shortlist filings').all().map((i) => i.json);
if (filings[0].none !== undefined) return [{ json: filings[0] }];
const pages = $input.all().map((i) => bodyOf(i.json));
const picked = pickReleases(filings, pages, DESK.desk);
const problem = pages.every((p) => !p) ? 'SEC filing pages could not be opened' : '';
return picked.length ? picked.map(secItem) : [secItem({ none: problem, url: 'https://www.sec.gov/robots.txt' })];
`);
  add(httpText("SEC: press releases", [X(12), 0], SEC_AGENT, { size: 5, interval: 1100 }));
  code("Build candidates", [X(13), 0], `
const cfg = settings();
const releases = $('Pick press releases').all().map((i) => i.json);
const problems = [];
let stories = [];
if (releases[0].none === undefined) stories = secStories(releases, $input.all().map((i) => bodyOf(i.json)));
else if (releases[0].none) problems.push(releases[0].none);
const feeds = $('Official feeds').all().map((i) => bodyOf(i.json));
DESK.feeds.forEach((f, i) => {
  if (!/<(item|entry)[\\s>]/i.test(feeds[i] || '')) problems.push(f.label + ' feed did not open');
  else stories.push(...parseFeed(feeds[i], f));
});
if (problems.length > DESK.feeds.length) throw new Error('No news source could be opened: ' + problems.join('; '));
const recent = $('Our recent posts').first().json || {};
let logged = [];
try { logged = $('Read log').all().map((i) => i.json.canonical_url).filter(Boolean); } catch (e) {}
const memory = $getWorkflowStaticData('global');
const candidates = buildCandidates(stories, {
  lookbackHours: feedLookback(),
  seenUrls: [...logged, ...(recent.via_urls || []), ...(memory.seen || [])],
  recentTitles: (recent.posts || []).map((p) => p.title),
});
if (!candidates.length) {
  if (releases[0].none) throw new Error('No news found, because ' + releases[0].none + '. The SEC may be refusing this server.');
  return []; // a day without news: stop quietly
}
return [{ json: { candidates, problems, request: chooseRequest(cfg, DESK, candidates, recent) } }];
`);
  copy("Claude: research", [X(14), 0], { name: "Claude: choose", edit: (n) => { delete n.onError; return n; } });
  code("Read choice", [X(15), 0], `
const cfg = settings();
const { candidates } = $('Build candidates').first().json;
const picks = readChoice($json ?? $input.first().json, candidates, cfg.MAX_ARTICLES + cfg.BACKUP_STORIES);
const memory = $getWorkflowStaticData('global');
const day = $('Shortlist filings').first().json.day; // this day's filings are done; not read again after a holiday
if (day) memory.secDay = day;
return picks.map((story) => ({ json: { story, request: factsRequest(cfg, DESK, story) } }));
`.replace("$json ?? ", ""));

  // ---------------- C. Facts and writing (one item per story) ----------------
  copy("Claude: research", [X(16), 0], { name: "Claude: facts" });
  copy("Research: continue if paused", [X(17), 0], { name: "Facts: continue if paused" });
  copy("Claude: research (resume)", [X(18), 0], { name: "Claude: facts (resume)" });
  code("Fact notes", [X(19), 0], `
const prev = same('Facts: continue if paused');
const responses = prev.resumed ? [prev.research1, $json] : [prev.research1];
return { json: { story: prev.story, research: readFacts(prev.story, responses), usage: sumUsage([prev.research1, $json]) } };
`, { each: true });
  copy("Facts found?", [X(20), 0]);
  copy("No-facts rows", [X(21), -240], { edit: (n) => { n.parameters.jsCode = n.parameters.jsCode.replace("could not get the article: ", "not enough facts: "); return n; } });
  copy("Log: no facts", [X(22), -240]);
  code("Build article request", [X(21), 0], `
const cfg = settings();
cfg.prompts = { ...cfg.prompts, write: writePrompt(cfg, DESK) };
const recent = relatedPosts($('Our recent posts').first().json || {}, DESK.desk);
return { json: { ...$json, request: writeRequest(cfg, $json.story, $json.research, recent) } };
`, { each: true });
  copy("Claude: write", [X(22), 0]);
  code("Check article", [X(23), 0], `
const prev = same('Build article request');
const usage = sumUsage([$json]);
const base = { story: prev.story, research: prev.research, usage: { cost: prev.usage.cost + usage.cost, input: prev.usage.input + usage.input, output: prev.usage.output + usage.output } };
const out = parseJsonResponse($json);
if (out.error) return { json: { ...base, failed: 'writing failed: ' + out.error } };
const a = out.data;
const source = prev.research.sourceText;
const article = {
  ...a,
  title: cleanLine(a.title), preview: cleanLine(a.preview), body_markdown: normalizeBody(a.body_markdown),
  tickers: checkedTickers(normalizeTickers([...prev.story.tickers, ...(a.tickers || [])]), prev.story, source),
};
article.sources = checkedSources(article, prev.research);
// Official announcements repeat set phrases ("expected in the first quarter of 2027, subject to"), so a short match is fine; a copied sentence is not.
const orig = originality(article.body_markdown, source, { maxShared: 0.06, maxRun: 18 });
if (!orig.ok) return { json: { ...base, failed: 'wording too close to the source (' + Math.round(orig.sharedRatio * 100) + '% shared)' } };
const wrong = unknownNumbers(article, source, prev.story.published);
if (wrong.length) return { json: { ...base, failed: 'figures not found in the source: ' + wrong.slice(0, 6).join(', ') } };
return { json: { ...base, failed: '', article } };
`, { each: true });
  copy("Article written?", [X(24), 0]);
  copy("Write-failed rows", [X(25), -240]);
  copy("Log: write failed", [X(26), -240]);
  code("Keep best", [X(25), 0], `
// The best stories that worked, in the order Claude ranked them. Unused backups are not logged.
const max = $('Config').first().json.MAX_ARTICLES || 1;
return $input.all().map((it, i) => ({ it, i })).sort((a, b) => a.it.json.story.order - b.it.json.story.order).slice(0, max)
  .map(({ it, i }) => ({ json: it.json, pairedItem: { item: i } }));
`, { withLib: false });

  // ---------------- D. Publish: same nodes as Mining ----------------
  copy("Prepare post", [X(26), 0], { edit: (n) => { // "US$12.5 billion" becomes us12-5-billion in the address, not us125-billion
    const js = n.parameters.jsCode.replace("slugify(article.title)", "slugify(article.title.replace(/(\\d)\\.(\\d)/g, '$1-$2'))");
    if (js === n.parameters.jsCode) throw new Error("Prepare post changed in the mining workflow");
    n.parameters.jsCode = js; return n;
  } });
  copy("OpenAI: image", [X(27), 0]);
  copy("Attach image path", [X(28), 0]);
  copy("GitHub: upload image", [X(29), 0]);
  code("Build post file", [X(30), 0], `
const { imageB64, ...p } = same('Attach image path'); // drop the image data, it is already on GitHub
const markdown = buildPost({ article: p.article, story: p.story, slug: p.slug, date: p.date, draft: p.draft, imagePath: p.imagePath, reviewNote: p.reviewNote, desk: DESK.desk, via: { label: p.story.label, official: true } });
return { json: { ...p, markdown } };
`, { each: true });
  copy("GitHub: create post", [X(31), 0]);
  copy("Log row", [X(32), 0]);
  copy("Log: written", [X(33), 0]);
  code("Run summary", [X(34), 0], `
const rows = (name) => { try { return $(name).all().map((i) => i.json); } catch (e) { return []; } };
const done = rows('Log row');
const skipped = [...rows('No-facts rows'), ...rows('Write-failed rows')];
const { problems, candidates } = $('Build candidates').first().json;
const choosing = sumUsage([$('Claude: choose').first().json]).cost;
const total = choosing + [...done, ...skipped].reduce((s, r) => s + Number(r.cost_usd || 0), 0);
const drafts = done.filter((r) => r.status === 'draft').length;
return [{ json: {
  to: $('Config').first().json.NOTIFY_EMAIL,
  subject: 'Market Beacon ' + DESK.name + ' news: ' + done.length + ' written' + (drafts ? ' (' + drafts + ' to approve)' : '') + ', ' + skipped.length + ' skipped',
  html: summaryHtml(done, skipped, total, DESK.desk) + '<p>Stories looked at: ' + candidates.length + '.</p>' + (problems.length ? '<p>Sources with a problem: ' + problems.map((p) => esc(p)).join('; ') + '</p>' : ''),
} }];
`);
  copy("Email summary", [X(35), 0]);

  // ---------------- Wiring ----------------
  link(trigger, "Config");
  chain("Run manually", "Config", "SEC: company list", "Our recent posts", "Read log", "Feed list", "Official feeds", "SEC: days", "SEC: daily lists", "Shortlist filings", "SEC: filing pages", "Pick press releases", "SEC: press releases", "Build candidates", "Claude: choose", "Read choice", "Claude: facts", "Facts: continue if paused", "Claude: facts (resume)", "Fact notes", "Facts found?");
  link("Facts found?", "Build article request", 0);
  link("Facts found?", "No-facts rows", 1);
  chain("No-facts rows", "Log: no facts");
  chain("Build article request", "Claude: write", "Check article", "Article written?");
  link("Article written?", "Keep best", 0);
  link("Article written?", "Write-failed rows", 1);
  chain("Write-failed rows", "Log: write failed");
  chain("Keep best", "Prepare post", "OpenAI: image", "Attach image path", "GitHub: upload image", "Build post file", "GitHub: create post", "Log row", "Log: written", "Run summary", "Email summary");

  add({
    name: "Read me", type: "n8n-nodes-base.stickyNote", typeVersion: 1, position: [X(0) - 40, -560],
    parameters: { width: 760, height: 400, content: `## Market Beacon ${desk.name} news\nWeekdays: reads official company announcements (SEC) and official feeds of the last business day → Claude chooses the best ones → collects the facts → writes our own article → every figure is checked against the source → image, GitHub, log and email, the same way as Mining.\n\n**Setup** (details in automation/desk-news/README.md):\n1. Fill in **Config**: SEC_CONTACT, PREVIEW_KEY, NOTIFY_EMAIL.\n2. Pick the credentials (the same ones as in the mining workflow).\n3. Pick the spreadsheet in the 4 Google Sheets nodes (tab **${desk.logTab}**).\n4. Settings → Error workflow → *MBR desk news: error alert*.\n5. **Run manually**, check the draft, then activate.\n\nDon't edit the code nodes here: change automation/desk-news and rebuild.` },
  });

  return { name: desk.workflow, nodes, connections, pinData: {}, settings: { executionOrder: "v1", timezone: "America/New_York", saveManualExecutions: true, callerPolicy: "workflowsFromSameOwner" }, meta: { templateCredsSetupCompleted: false } };
}

function sourceTest() {
  const name = "MBR source test";
  const { nodes, connections, add, chain } = builder(name);
  const seen = new Set();
  const sources = [
    { source: "SEC company list", url: "https://www.sec.gov/files/company_tickers_exchange.json", expect: '"fields"' },
    { source: "SEC daily list", url: "https://www.sec.gov/Archives/edgar/daily-index/2026/QTR4/form.20261221.idx", expect: "8-K" },
    { source: "SEC filing page", url: "https://www.sec.gov/Archives/edgar/data/927628/0001193125-26-504393-index.htm", expect: "EX-99.1" },
    { source: "SEC press release", url: "https://www.sec.gov/Archives/edgar/data/927628/000119312526504393/d193636dex991.htm", expect: "Capital One" },
    ...Object.values(DESKS).flatMap((d) => d.feeds.map((f) => ({ source: `${d.name}: ${f.label}`, url: f.url, expect: "<item|<entry" }))),
  ].filter((s) => (seen.has(s.url) ? false : seen.add(s.url)));
  add({ name: "Run manually", type: "n8n-nodes-base.manualTrigger", typeVersion: 1, position: [0, 0], parameters: {} });
  add({ name: "Sources", type: "n8n-nodes-base.code", typeVersion: 2, position: [240, 0], parameters: { jsCode: `const EMAIL = ""; // your email: the SEC wants to know who is reading. It is only sent to sec.gov.\nif (!/.+@.+/.test(EMAIL)) throw new Error("Please fill in EMAIL at the top of the Sources node.");\nconst sources = ${JSON.stringify(sources, null, 2)};\nreturn sources.map((s) => ({ json: { ...s, agent: s.url.includes("sec.gov") ? "Market Beacon Report " + EMAIL : "${SITE_AGENT}" } }));` } });
  add(httpText("Open each source", [480, 0], "={{ $json.agent }}"));
  add({ name: "Result", type: "n8n-nodes-base.code", typeVersion: 2, position: [720, 0], parameters: { jsCode: `const answers = $input.all();\nreturn $('Sources').all().map((s, i) => {\n  const a = answers[i] ? answers[i].json : {};\n  const text = typeof a.data === 'string' ? a.data : '';\n  const works = !a.error && s.json.expect.split('|').some((e) => text.includes(e));\n  const detail = works ? text.length + ' characters' : a.error ? String(a.error.message || a.error.status || JSON.stringify(a.error)).slice(0, 160) : 'opened, but not the expected content: ' + text.slice(0, 80);\n  return { json: { source: s.json.source, result: works ? 'WORKS' : 'BLOCKED', detail } };\n}).sort((a, b) => (a.json.result < b.json.result ? -1 : 1));` } });
  chain("Run manually", "Sources", "Open each source", "Result");
  return { name, nodes, connections, pinData: {}, settings: { executionOrder: "v1", saveManualExecutions: true }, meta: {} };
}

function errorAlert() {
  const name = "MBR desk news: error alert";
  const { nodes, connections, add, chain } = builder(name);
  const gmail = structuredClone(mining.nodes.find((n) => n.name === "Email summary").credentials);
  add({ name: "When a news workflow fails", type: "n8n-nodes-base.errorTrigger", typeVersion: 1, position: [0, 0], parameters: {} });
  add({
    name: "Email the error", type: "n8n-nodes-base.gmail", typeVersion: 2.1, position: [260, 0], credentials: gmail,
    parameters: { resource: "message", operation: "send", sendTo: "", subject: "={{ $json.workflow.name }} FAILED: {{ $json.execution.lastNodeExecuted }}", emailType: "html", message: '=<p>The workflow <b>{{ $json.workflow.name }}</b> stopped with an error.</p><p><b>Node:</b> {{ $json.execution.lastNodeExecuted }}<br><b>Error:</b> {{ $json.execution.error.message }}</p><p><a href="{{ $json.execution.url }}">Open the failed run in n8n</a></p>', options: { appendAttribution: false } },
  });
  chain("When a news workflow fails", "Email the error");
  return { name, nodes, connections, pinData: {}, settings: { executionOrder: "v1" }, meta: {} };
}

const files = { "n8n-stocks-news.json": deskWorkflow(DESKS.stocks), "n8n-tech-news.json": deskWorkflow(DESKS.tech), "n8n-source-test.json": sourceTest(), "n8n-desk-news-errors.json": errorAlert() };
for (const [f, wf] of Object.entries(files)) { write(f, wf); console.log(`wrote ${f} (${wf.nodes.length} nodes)`); }
