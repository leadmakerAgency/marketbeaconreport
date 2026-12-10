// Builds the two n8n workflows for the Market Beacon mining news robot:
//   n8n-mining-news.json         the daily workflow
//   n8n-mining-news-errors.json  emails you when the daily workflow fails
// Usage: node build-workflow.mjs
//
// The Code nodes carry lib.mjs, the prompts and the schemas inline, so n8n runs exactly the logic
// that test-logic.mjs and test-run.mjs test locally. Edit those files, then rebuild and re-import.
import fs from "node:fs";
import crypto from "node:crypto";
import { SCHEMAS } from "./schemas.mjs";

const here = (f) => new URL(f, import.meta.url);
const read = (f) => fs.readFileSync(here(f), "utf8");
const PROMPTS = Object.fromEntries(["select", "research", "write", "factcheck", "image"].map((k) => [k, read(`prompts/${k}.md`).trim()]));
const LIB = read("lib.mjs").replace(/^export /gm, "");
const BUNDLE = `// ---- shared library: generated from automation/mining-news (lib.mjs, prompts/, schemas.mjs). Do not edit here, rebuild instead. ----
const PROMPTS = ${JSON.stringify(PROMPTS)};
const SCHEMAS = ${JSON.stringify(SCHEMAS)};
${LIB}
// ---- end of shared library ----
`;

// Existing credentials in your n8n (same as the keyword autoblog). New ones show as "select a credential" after import.
const OWNER = { __rl: true, value: "leadmakerAgency", mode: "list", cachedResultName: "leadmakerAgency", cachedResultUrl: "https://github.com/leadmakerAgency" };
const REPO = { __rl: true, value: "marketbeaconreport", mode: "list", cachedResultName: "marketbeaconreport", cachedResultUrl: "https://github.com/leadmakerAgency/marketbeaconreport" };
const GITHUB_CRED = { githubApi: { id: "oPh1BILDv4rasQFO", name: "leadmakerAgency github" } };
const OPENAI_CRED = { openAiApi: { id: "TuUAbXRBeFVhVWxO", name: "Mark OpenAI Key" } };
const SHEETS_CRED = { googleSheetsOAuth2Api: { id: "8CGBmJJQ5Xzf0DxE", name: "Lead Agency Spreadsheet" } };
const DATAFORSEO_CRED = { httpBasicAuth: { id: "", name: "DataForSEO (API login)" } };
const ANTHROPIC_CRED = { httpHeaderAuth: { id: "", name: "Anthropic API key" } };
const GMAIL_CRED = { gmailOAuth2: { id: "", name: "Gmail account" } };
const SHEET_DOC = { __rl: true, value: "", mode: "list" }; // pick the Market Beacon sheet after import
const LOG_TAB = { __rl: true, value: "Mining news log", mode: "name" };

const id = () => crypto.randomUUID();
const nodes = [];
const connections = {};
const add = (n) => (nodes.push({ id: id(), ...n }), n.name);
const link = (from, to, output = 0) => {
  connections[from] ??= { main: [] };
  while (connections[from].main.length <= output) connections[from].main.push([]);
  connections[from].main[output].push({ node: to, type: "main", index: 0 });
};
const chain = (...names) => names.slice(1).forEach((n, i) => link(names[i], n));

// Item from an earlier node that belongs to the current item. Falls back to the same position when n8n has no
// pairing info (GitHub and some other nodes don't keep it); every node on this path outputs one item per input.
const SAME = "const same = (n) => { try { return $(n).item.json; } catch (e) { return $(n).all()[$itemIndex].json; } };\n";
const code = (name, pos, js, { each = false, withLib = true } = {}) =>
  add({ name, type: "n8n-nodes-base.code", typeVersion: 2, position: pos, parameters: { ...(each ? { mode: "runOnceForEachItem" } : {}), jsCode: (withLib ? BUNDLE + "\n" : "") + (js.includes("same(") ? SAME : "") + js.trim() } });

const claude = (name, pos, { failSoft = true } = {}) =>
  add({
    name, type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position: pos,
    parameters: {
      method: "POST", url: "https://api.anthropic.com/v1/messages",
      authentication: "genericCredentialType", genericAuthType: "httpHeaderAuth",
      sendHeaders: true, headerParameters: { parameters: [{ name: "anthropic-version", value: "2026-10-21" }, { name: "content-type", value: "application/json" }] },
      sendBody: true, specifyBody: "json", jsonBody: "={{ JSON.stringify($json.request) }}",
      options: { timeout: 300000 },
    },
    credentials: ANTHROPIC_CRED,
    retryOnFail: true, maxTries: 3, waitBetweenTries: 5000,
    ...(failSoft ? { onError: "continueRegularOutput" } : {}),
  });

// Every log column is mapped explicitly to the field of the same name. (Auto-map is lost as soon as the sheet is
// re-picked in n8n, which switches the node to manual mapping with all values empty.)
const LOG_COLUMNS = ["date_seen", "canonical_url", "source_title", "status", "reason", "our_title", "post_path", "link", "preview_url", "admin_url", "primary_source", "searches", "input_tokens", "output_tokens", "cost_usd", "run_id"];
const logColumns = () => ({
  mappingMode: "defineBelow",
  value: Object.fromEntries(LOG_COLUMNS.map((c) => [c, `={{ $json.${c} }}`])),
  matchingColumns: [],
  schema: LOG_COLUMNS.map((c) => ({ id: c, displayName: c, required: false, defaultMatch: false, display: true, type: "string", canBeUsedToMatch: true })),
});
const sheetAppend = (name, pos) =>
  add({
    name, type: "n8n-nodes-base.googleSheets", typeVersion: 4.7, position: pos,
    parameters: { operation: "append", documentId: SHEET_DOC, sheetName: LOG_TAB, columns: logColumns(), options: {} },
    credentials: SHEETS_CRED, onError: "continueRegularOutput", retryOnFail: true, maxTries: 3, waitBetweenTries: 5000,
  });

const ifNode = (name, pos, left, right) =>
  add({
    name, type: "n8n-nodes-base.if", typeVersion: 2, position: pos,
    parameters: {
      conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "loose" }, conditions: [{ id: id(), leftValue: left, rightValue: right, operator: { type: "string", operation: "equals" } }], combinator: "and" },
      options: {},
    },
  });

// ---------------- Section A: intake ----------------
const X = (i) => i * 240; // main path runs left to right at y = 0; side branches sit above so they run first
add({ name: "Every day 19:00 UTC", type: "n8n-nodes-base.scheduleTrigger", typeVersion: 1.2, position: [X(0), 0], parameters: { rule: { interval: [{ triggerAtHour: 19 }] } } });
add({ name: "Run manually", type: "n8n-nodes-base.manualTrigger", typeVersion: 1, position: [X(0), 200], parameters: {} });

code("Config", [X(1), 0], `
// ===== All settings for the mining news robot. Change them here. =====
return [{ json: {
  SITE: "https://www.marketbeaconreport.com",
  // Models (claude-haiku-5-5 is the cheapest; claude-sonnet-5-5 / claude-opus-5-5 write better)
  MODEL_SELECT: "claude-haiku-5-5",
  MODEL_RESEARCH: "claude-haiku-5-5",
  MODEL_WRITE: "claude-haiku-5-5",
  MODEL_CHECK: "claude-haiku-5-5",
  EFFORT_SELECT: "low", EFFORT_RESEARCH: "medium", EFFORT_WRITE: "high", EFFORT_CHECK: "high",
  MAX_ARTICLES: 3,        // most stories per run
  DRAFT: false,           // false = publish live straight away; true = save as drafts to approve in /admin
  LOOKBACK_HOURS: 30,     // only consider feed items newer than this
  MAX_SEARCHES: 4,        // web searches per story ($0.01 each)
  MAX_FETCHES: 3,         // web pages read per story
  FETCH_MAX_TOKENS: 6000, // cap on each page read
  PREVIEW_KEY: "",        // same value as PREVIEW_KEY in Vercel; makes the email preview links work
  NOTIFY_EMAIL: "",       // where the run summary goes (sent from the Gmail account connected in "Email summary")
}}];
`, { withLib: false });

add({
  // DataForSEO Google News search (plain HTTP Request node: works without the DataForSEO community package).
  // It asks Google, not MINING.COM, so MINING.COM's firewall is never involved. Google News in DataForSEO does not
  // accept "site:", so the query is the domain itself and "Find new stories" keeps only mining.com links.
  name: "DataForSEO: Google News", type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position: [X(2), 0],
  parameters: {
    method: "POST",
    url: "https://api.dataforseo.com/v3/serp/google/news/live/advanced",
    authentication: "genericCredentialType", genericAuthType: "httpBasicAuth",
    sendBody: true, specifyBody: "json",
    // resolve_goto_urls: Google News gives google.com/goto redirect links; this makes DataForSEO return the real
    // article URLs (takes ~50 s, same price). Newest first; 50 results cover well over a day of MINING.COM stories.
    jsonBody: JSON.stringify([{ keyword: "mining.com", location_name: "United States", language_name: "English", depth: 50, search_param: "&tbs=sbd:1", resolve_goto_urls: true }], null, 2),
    options: { timeout: 300000 },
  },
  credentials: DATAFORSEO_CRED,
  retryOnFail: true, maxTries: 3, waitBetweenTries: 10000,
});
add({
  name: "Our recent posts", type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position: [X(3), 0],
  parameters: { url: "https://www.marketbeaconreport.com/api/posts/recent", options: { timeout: 30000 } },
  retryOnFail: true, maxTries: 3, waitBetweenTries: 5000,
});
add({
  name: "Read log", type: "n8n-nodes-base.googleSheets", typeVersion: 4.7, position: [X(4), 0],
  parameters: { documentId: SHEET_DOC, sheetName: LOG_TAB, options: {} },
  credentials: SHEETS_CRED, alwaysOutputData: true, onError: "continueRegularOutput", retryOnFail: true, maxTries: 3, waitBetweenTries: 5000,
});
code("Find new stories", [X(5), 0], `
const cfg = { ...$('Config').first().json, prompts: PROMPTS, schemas: SCHEMAS };
const search = $('DataForSEO: Google News').first().json;
const recent = $('Our recent posts').first().json || {};
let logged = [];
try { logged = $('Read log').all().map((i) => i.json.canonical_url).filter(Boolean); } catch (e) {}
const memory = $getWorkflowStaticData('global');
const items = parseDataForSeoNews(search, { domain: 'mining.com' });
if (!items.length) throw new Error('DataForSEO returned no MINING.COM stories. What came back: ' + describeDataForSeo(search));
const candidates = pickCandidates(items, {
  lookbackHours: cfg.LOOKBACK_HOURS,
  minWords: 0, // Google News gives headline + snippet only
  seenUrls: [...logged, ...(recent.via_urls || []), ...(memory.seen || [])],
  recentTitles: (recent.posts || []).map((p) => p.title),
});
if (!candidates.length) return []; // nothing new today: stop quietly
return [{ json: { candidates, request: selectRequest(cfg, candidates, recent) } }];
`);

// ---------------- Section B: pick the stories ----------------
claude("Claude: pick stories", [X(6), 0], { failSoft: false });
code("Stories to write", [X(7), 0], `
const cfg = { ...$('Config').first().json, prompts: PROMPTS, schemas: SCHEMAS };
const { candidates } = $('Find new stories').first().json;
const res = readPicks($input.first().json, candidates, cfg.MAX_ARTICLES);
if (res.error) throw new Error('Story selection failed: ' + res.error);
const memory = $getWorkflowStaticData('global');
memory.seen = [...new Set([...(memory.seen || []), ...res.skipped.map((s) => s.canonical)])].slice(-3000);
return res.picks.map((story, i) => ({ json: { story, request: researchRequest(cfg, story) }, pairedItem: { item: 0 } }));
`);
code("Not-selected rows", [X(7), -420], `
const cfg = $('Config').first().json;
const { candidates } = $('Find new stories').first().json;
const res = readPicks($input.first().json, candidates, cfg.MAX_ARTICLES);
return res.skipped.map((s) => ({ json: {
  date_seen: new Date().toISOString(), canonical_url: s.canonical, source_title: s.title, status: 'not selected', reason: s.reason,
  our_title: '', post_path: '', link: '', preview_url: '', admin_url: '', primary_source: '', searches: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0, run_id: $execution.id,
} }));
`);
sheetAppend("Log: not selected", [X(8), -420]);

// ---------------- Section C: research, write, check, publish (one item per story) ----------------
claude("Claude: research", [X(8), 0]);
code("Research: continue if paused", [X(9), 0], `
const prev = same('Stories to write');
const cont = continueRequest(prev.request, $json);
return { json: { story: prev.story, research1: $json, resumed: cont.resumed, request: cont.request } };
`, { each: true });
claude("Claude: research (resume)", [X(10), 0]);
code("Research brief", [X(11), 0], `
const prev = same('Research: continue if paused');
const responses = prev.resumed ? [prev.research1, $json] : [prev.research1];
const research = collectResearch(responses);
const usage = sumUsage([prev.research1, $json]);
return { json: { story: prev.story, research, usage } };
`, { each: true });
ifNode("Verified?", [X(12), 0], "={{ $json.research.verdict }}", "VERIFIED");
code("Unverified rows", [X(13), -240], `
const p = $json;
return { json: {
  date_seen: new Date().toISOString(), canonical_url: p.story.canonical, source_title: p.story.title, status: 'skipped', reason: 'not verified: ' + p.research.reason,
  our_title: '', post_path: '', link: '', preview_url: '', admin_url: '', primary_source: p.research.primaryUrl || '', searches: p.research.searches,
  input_tokens: p.usage.input, output_tokens: p.usage.output, cost_usd: p.usage.cost, run_id: $execution.id,
} };
`, { each: true, withLib: false });
sheetAppend("Log: unverified", [X(14), -240]);

code("Build article request", [X(13), 0], `
const cfg = { ...$('Config').first().json, prompts: PROMPTS, schemas: SCHEMAS };
const recent = $('Our recent posts').first().json || {};
return { json: { ...$json, request: writeRequest(cfg, $json.story, $json.research, recent) } };
`, { each: true });
claude("Claude: write", [X(14), 0]);
code("Check article", [X(15), 0], `
const cfg = { ...$('Config').first().json, prompts: PROMPTS, schemas: SCHEMAS };
const prev = same('Build article request');
const usage = sumUsage([$json]);
const out = parseJsonResponse($json);
const base = { story: prev.story, research: prev.research, usage: { ...prev.usage, cost: prev.usage.cost + usage.cost, input: prev.usage.input + usage.input, output: prev.usage.output + usage.output } };
if (out.error) return { json: { ...base, failed: 'writing failed: ' + out.error } };
const a = out.data;
const article = {
  ...a,
  title: cleanLine(a.title), preview: cleanLine(a.preview), body_markdown: normalizeBody(a.body_markdown),
  tickers: normalizeTickers([...(a.tickers || []), ...(prev.story.tickers || [])]),
};
article.sources = checkedSources(article, prev.research);
const orig = originality(article.body_markdown, prev.story.text);
return { json: { ...base, failed: '', article, originality: orig, request: factcheckRequest(cfg, prev.research, article) } };
`, { each: true });
ifNode("Article written?", [X(16), 0], "={{ $json.failed }}", "");
code("Write-failed rows", [X(17), -240], `
const p = $json;
return { json: {
  date_seen: new Date().toISOString(), canonical_url: p.story.canonical, source_title: p.story.title, status: 'failed', reason: p.failed,
  our_title: '', post_path: '', link: '', preview_url: '', admin_url: '', primary_source: p.research.primaryUrl || '', searches: p.research.searches,
  input_tokens: p.usage.input, output_tokens: p.usage.output, cost_usd: p.usage.cost, run_id: $execution.id,
} };
`, { each: true, withLib: false });
sheetAppend("Log: write failed", [X(18), -240]);

claude("Claude: fact-check", [X(17), 0]);
code("Apply fact-check", [X(18), 0], `
const cfg = { ...$('Config').first().json, prompts: PROMPTS, schemas: SCHEMAS };
const recent = $('Our recent posts').first().json || {};
const prev = same('Check article');
const fcUsage = sumUsage([$json]);
const usage = { cost: prev.usage.cost + fcUsage.cost, input: prev.usage.input + fcUsage.input, output: prev.usage.output + fcUsage.output };
const article = { ...prev.article };
const notes = [];
let orig = prev.originality;
const fc = parseJsonResponse($json);
if (fc.error) notes.push('fact-check did not run: ' + fc.error);
else if (fc.data.result === 'fixed') {
  article.body_markdown = normalizeBody(fc.data.corrected_body_markdown || article.body_markdown);
  orig = originality(article.body_markdown, prev.story.text);
  notes.push('fact-check fixed: ' + fc.data.problems.map((p) => p.issue).join('; '));
} else if (fc.data.result === 'fail') notes.push('fact-check FAILED: ' + fc.data.problems.map((p) => p.claim + ' (' + p.issue + ')').join('; '));
if (!orig.ok) notes.push('wording too close to the MINING.COM tip (' + Math.round(orig.sharedRatio * 100) + '% shared)');
notes.push(...articleIssues(article));
// Only real risks hold a post back: a failed or missing fact-check, or wording copied from MINING.COM.
// Format notes (length, missing boxes) are reported in the email but do not stop publishing.
const forceDraft = (!fc.error && fc.data.result === 'fail') || !!fc.error || !orig.ok;
const draft = cfg.DRAFT === true || forceDraft;
const slug = uniqueSlug(slugify(article.title), recent.slugs || []);
const date = new Date().toISOString().replace(/\\.\\d{3}Z$/, 'Z');
const day = date.slice(0, 10);
return { json: {
  story: prev.story, research: prev.research, usage, article, draft, slug, date, day,
  reviewNote: notes.join(' | '),
  factcheck: fc.error ? 'error' : fc.data.result,
  imagePath: 'public/images/posts/' + slug + '-' + $execution.id + '.jpg',
  postPath: 'content/posts/' + day + '-' + slug + '.md',
  links: postLinks(cfg, slug, day),
  imageRequest: { model: 'gpt-image-2', prompt: imagePrompt(cfg, article), size: '1536x1024', output_format: 'jpeg', output_compression: 85, n: 1 },
} };
`, { each: true });

add({
  name: "OpenAI: image", type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position: [X(19), 0],
  parameters: {
    method: "POST", url: "https://api.openai.com/v1/images/generations",
    authentication: "predefinedCredentialType", nodeCredentialType: "openAiApi",
    sendBody: true, specifyBody: "json", jsonBody: "={{ JSON.stringify($json.imageRequest) }}",
    options: { timeout: 180000 },
  },
  credentials: OPENAI_CRED, retryOnFail: true, maxTries: 3, waitBetweenTries: 5000,
});
// The image goes to GitHub as the base64 text OpenAI returns, through the GitHub REST API. No n8n binary files:
// on n8n with filesystem binary storage, a file passed through a Code node reaches the GitHub node as a
// "filesystem-v2" reference, and GitHub rejects it ("content is not valid Base64").
code("Attach image path", [X(20), 0], `
const b64 = $json.data && $json.data[0] && $json.data[0].b64_json;
if (!b64) throw new Error('OpenAI returned no image: ' + JSON.stringify($json).slice(0, 300));
return { json: { ...same('Apply fact-check'), imageB64: b64 } };
`, { each: true, withLib: false });
add({
  name: "GitHub: upload image", type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position: [X(22), 0],
  parameters: {
    method: "PUT",
    url: "=https://api.github.com/repos/leadmakerAgency/marketbeaconreport/contents/{{ $json.imagePath }}",
    authentication: "predefinedCredentialType", nodeCredentialType: "githubApi",
    sendHeaders: true, headerParameters: { parameters: [{ name: "Accept", value: "application/vnd.github+json" }, { name: "X-GitHub-Api-Version", value: "2022-11-28" }] },
    sendBody: true, specifyBody: "json",
    jsonBody: "={{ JSON.stringify({ message: 'Image for: ' + $json.article.title, content: $json.imageB64 }) }}",
    options: { timeout: 120000 },
  },
  credentials: GITHUB_CRED, retryOnFail: true, maxTries: 3, waitBetweenTries: 5000,
});
code("Build post file", [X(23), 0], `
const { imageB64, ...p } = same('Attach image path'); // drop the image data, it is already on GitHub
const markdown = buildPost({ article: p.article, story: p.story, slug: p.slug, date: p.date, draft: p.draft, imagePath: p.imagePath, reviewNote: p.reviewNote });
return { json: { ...p, markdown } };
`, { each: true });
add({
  name: "GitHub: create post", type: "n8n-nodes-base.github", typeVersion: 1.1, position: [X(24), 0],
  parameters: { resource: "file", owner: OWNER, repository: REPO, filePath: "={{ $json.postPath }}", fileContent: "={{ $json.markdown }}", commitMessage: "=News: {{ $json.article.title }}" },
  credentials: GITHUB_CRED, retryOnFail: true, maxTries: 3, waitBetweenTries: 5000,
});
code("Log row", [X(25), 0], `
const p = same('Build post file');
const memory = $getWorkflowStaticData('global');
memory.seen = [...new Set([...(memory.seen || []), p.story.canonical])].slice(-3000);
return { json: {
  date_seen: new Date().toISOString(), canonical_url: p.story.canonical, source_title: p.story.title,
  status: p.draft ? 'draft' : 'published', reason: p.reviewNote, our_title: p.article.title, post_path: p.postPath,
  link: p.links.live, preview_url: p.links.preview, admin_url: p.links.admin, primary_source: p.research.primaryUrl || '',
  searches: p.research.searches, input_tokens: p.usage.input, output_tokens: p.usage.output, cost_usd: p.usage.cost, run_id: $execution.id,
} };
`, { each: true, withLib: false });
sheetAppend("Log: written", [X(26), 0]);
code("Run summary", [X(27), 0], `
const rows = (name) => { try { return $(name).all().map((i) => i.json); } catch (e) { return []; } };
const done = rows('Log row');
const skipped = [...rows('Unverified rows'), ...rows('Write-failed rows')];
const total = [...done, ...skipped].reduce((s, r) => s + Number(r.cost_usd || 0), 0) + sumUsage(rows('Claude: pick stories')).cost;
const drafts = done.filter((r) => r.status === 'draft').length;
return [{ json: {
  to: $('Config').first().json.NOTIFY_EMAIL,
  subject: 'Market Beacon mining news: ' + done.length + ' written' + (drafts ? ' (' + drafts + ' drafts to review)' : '') + ', ' + skipped.length + ' skipped',
  html: summaryHtml(done, skipped, total),
} }];
`);
add({
  name: "Email summary", type: "n8n-nodes-base.gmail", typeVersion: 2.1, position: [X(28), 0],
  parameters: { resource: "message", operation: "send", sendTo: "={{ $json.to }}", subject: "={{ $json.subject }}", emailType: "html", message: "={{ $json.html }}", options: { appendAttribution: false } },
  credentials: GMAIL_CRED, onError: "continueRegularOutput", retryOnFail: true, maxTries: 3, waitBetweenTries: 5000,
});

// ---------------- Wiring ----------------
chain("Every day 19:00 UTC", "Config");
chain("Run manually", "Config");
chain("Config", "DataForSEO: Google News", "Our recent posts", "Read log", "Find new stories", "Claude: pick stories");
link("Claude: pick stories", "Not-selected rows"); // runs first (it sits higher on the canvas)
link("Claude: pick stories", "Stories to write");
chain("Not-selected rows", "Log: not selected");
chain("Stories to write", "Claude: research", "Research: continue if paused", "Claude: research (resume)", "Research brief", "Verified?");
link("Verified?", "Build article request", 0);
link("Verified?", "Unverified rows", 1);
chain("Unverified rows", "Log: unverified");
chain("Build article request", "Claude: write", "Check article", "Article written?");
link("Article written?", "Claude: fact-check", 0);
link("Article written?", "Write-failed rows", 1);
chain("Write-failed rows", "Log: write failed");
chain("Claude: fact-check", "Apply fact-check", "OpenAI: image", "Attach image path", "GitHub: upload image", "Build post file", "GitHub: create post", "Log row", "Log: written", "Run summary", "Email summary");

// Sticky note with the setup checklist
add({
  name: "Read me", type: "n8n-nodes-base.stickyNote", typeVersion: 1, position: [X(0) - 40, -700],
  parameters: { width: 760, height: 520, content: "## Market Beacon mining news\nDaily: DataForSEO finds new MINING.COM stories on Google News → Claude picks stories → researches primary sources → writes an original briefing → fact-check → image → commit to GitHub (Vercel publishes).\n\n**Setup** (details in automation/mining-news/README.md):\n1. Credentials: *Anthropic API key* (Header Auth, name `x-api-key`), DataForSEO, GitHub, OpenAI, Google Sheets, Gmail.\n2. Pick the Market Beacon spreadsheet in the 5 Google Sheets nodes (tab **Mining news log**).\n3. Fill PREVIEW_KEY and NOTIFY_EMAIL in **Config**.\n4. Settings → Error workflow → *MBR mining news: error alert*.\n5. Test with **Run manually**, then activate.\n\nAll other settings (models, number of stories, drafts on/off) are in **Config**. Don't edit the code nodes here: change automation/mining-news and rebuild." },
});

const workflow = {
  name: "MBR mining news",
  nodes, connections, pinData: {},
  settings: { executionOrder: "v1", timezone: "UTC", saveManualExecutions: true, callerPolicy: "workflowsFromSameOwner" },
  meta: { templateCredsSetupCompleted: false },
};
fs.writeFileSync(here("n8n-mining-news.json"), JSON.stringify(workflow, null, 2) + "\n");

// ---------------- Error alert workflow ----------------
const errNodes = [
  { id: id(), name: "When the news workflow fails", type: "n8n-nodes-base.errorTrigger", typeVersion: 1, position: [0, 0], parameters: {} },
  {
    id: id(), name: "Email the error", type: "n8n-nodes-base.gmail", typeVersion: 2.1, position: [260, 0],
    parameters: {
      resource: "message", operation: "send", sendTo: "", subject: "=Market Beacon mining news FAILED: {{ $json.execution.lastNodeExecuted }}", emailType: "html",
      message: "=<p>The mining news workflow stopped with an error.</p><p><b>Node:</b> {{ $json.execution.lastNodeExecuted }}<br><b>Error:</b> {{ $json.execution.error.message }}</p><p><a href=\"{{ $json.execution.url }}\">Open the failed run in n8n</a></p>",
      options: { appendAttribution: false },
    },
    credentials: GMAIL_CRED,
  },
];
const errWorkflow = { name: "MBR mining news: error alert", nodes: errNodes, connections: { "When the news workflow fails": { main: [[{ node: "Email the error", type: "main", index: 0 }]] } }, pinData: {}, settings: { executionOrder: "v1" }, meta: {} };
fs.writeFileSync(here("n8n-mining-news-errors.json"), JSON.stringify(errWorkflow, null, 2) + "\n");
console.log(`wrote n8n-mining-news.json (${nodes.length} nodes) and n8n-mining-news-errors.json`);
