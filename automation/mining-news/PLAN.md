# Mining news autopilot: full implementation plan

Status: **plan, not built yet** (written 10 December 2026)
Owner: Market Beacon Report
Runs on: **n8n** (the website changes live in this repo and deploy through Vercel as usual)

---


> **As built (10 Dec 2026).** The build follows this plan with these choices; where the sections below differ, this note wins.
> - **All four steps use Claude Haiku 5.5** (`claude-haiku-5-5`) by default; each can be switched in the Config node.
> - The feed is read with an **HTTP Request node** sending a browser-style User-Agent (MINING.COM returns 403 to n8n's RSS Read node) and parsed in a Code node.
> - The Anthropic key is an n8n **Header Auth** credential (`x-api-key`). Config is a Code node, not a Set node.
> - The flow has **no loops or re-merging branches**: stories run as parallel items; a paused research call is resumed by one always-run node; unverified or failed stories go to a Sheet log branch; fact-check failures, originality failures and format problems force `draft: true` with a `# review:` note instead of a rewrite.
> - **Update 10 Dec 2026:** MINING.COM's firewall (CloudFront) answers the n8n server with "403 Request blocked". The workflow no longer contacts MINING.COM at all: a DataForSEO Google News search (live, advanced, past day; an HTTP Request node, because the user's n8n has an older DataForSEO package; DataForSEO's Google News rejects `site:`, so the query is `mining.com`, newest first, with `resolve_goto_urls` so the links are real article URLs instead of google.com redirects; the code keeps only mining.com links. Measured 10 Dec: 14 of 20 results were mining.com, about US$0.01 per daily search at depth 50, ~50 s) and the workflow works from headline, link, time and snippet. Everything after story discovery is unchanged. Cost: about US$0.002 per daily search.
> - **Update 10 Dec 2026 (owner's decision):** articles publish live automatically (`DRAFT: false`). Only a failed or missing fact-check, or wording too close to MINING.COM, holds an article as a draft; format notes no longer do.
> - **Update 11 Dec 2026 (owner's decision): simplified.** No story picking, no primary-source verification, no fact-check step. The workflow takes the newest 3 new MINING.COM stories plus 2 backups, Claude opens each article (or finds the same news elsewhere if MINING.COM blocks it) and rewrites the facts in its own words, and the newest 3 that work are published. Failures are replaced by the next newest story.
> - Setup steps: [README.md](README.md).

## 1. What we are building, in one paragraph

Every day, n8n reads the free MINING.COM news feed, and Claude (Anthropic API) picks the 3 stories that matter most to Market Beacon readers. For each one, Claude goes and finds the **original sources** (company press releases, filings, government data), then writes an **original** Market Beacon briefing in our house style. That means our own headline, our own wording, the "The number" box, "What we're watching", sources listed and a credit link to MINING.COM. A second Claude pass checks every figure against the sources, and a code check makes sure we did not copy MINING.COM's wording. n8n then generates the photo, commits the post to GitHub, and Vercel publishes it. For the first two weeks every post is saved as a **draft** you approve in /admin, and you get one email per run listing them.

What it is **not**: a paraphrasing tool. We never rewrite MINING.COM's article. Their story is only the tip that tells us what happened. Why: Google's spam policy calls "copying content, changing it slightly… and republishing it" scraping spam, and it can demote the whole site. A close paraphrase is also a copyright risk.

---

## 2. Architecture at a glance

```
                    ┌──────────────────────── n8n: "MBR mining news" (daily 19:00 UTC) ───────────────────────┐
 mining.com/feed ──►│ 1 Intake      RSS → clean → drop already-seen (Google Sheet log)                         │
                    │ 2 Select      Claude picks up to 3 stories (JSON)                                         │
 site /api/posts ──►│               (knows our last 60 posts, so no repeats)                                    │
                    │ 3 Per story   Research (Claude + web search/fetch) → Write (JSON) → Originality check     │
                    │               → Fact-check (JSON) → Image (gpt-image-2) → Build .md → GitHub commit       │
                    │ 4 Report      Log every story + cost in the Sheet, email you the summary                 │
                    └──────────────────────────────────────────────┬─────────────────────────────────────────┘
                                                                   │ commits to main
                                                                   ▼
                                        GitHub leadmakerAgency/marketbeaconreport ──► Vercel ──► marketbeaconreport.com
                                        content/posts/YYYY-MM-DD-slug.md                  (draft: hidden until approved)
                                        public/images/posts/slug-id.jpg
```

Same publishing path as today's autoblog (GitHub node → commit → Vercel), so nothing new to host.

---

## 3. Decisions (defaults chosen, change any of them)

| # | Decision | Default in this plan | Alternatives |
|---|---|---|---|
| D1 | Model | **Chosen per step** in the Config node (`MODEL_SELECT`, `MODEL_RESEARCH`, `MODEL_WRITE`, `MODEL_CHECK`). Phase 2 test runs the same stories on Haiku 5.5 (`claude-haiku-5-5`), Sonnet 5.5 (`claude-sonnet-5-5`) and Opus 5.5 (`claude-opus-5-5`) side by side, and we pick by quality per step | All Haiku 5.5 (cheapest, ~$0.07/article) / Haiku research + Sonnet or Opus writing and fact-check / all Opus |
| D2 | Articles per day | **3** (max; fewer if the news is thin) | 1–10 |
| D3 | Run time | **Once daily, 19:00 UTC** (after the North American session, 06:00 in Sydney, so ASX readers see it in the morning) | Twice daily (11:00 + 19:00 UTC) |
| D4 | Review mode | **Drafts for the first 2 weeks**, then auto-publish | Always drafts / auto-publish from day 1 |
| D5 | Images | **gpt-image-2**, same as today ("AI-generated illustration.") | No image / Wikimedia (manual) |
| D6 | Run summary | **Email** after each run | Nothing / Slack |
| D7 | Log and memory | **New tab "Mining news log"** in the existing Market Beacon Google Sheet | n8n Data Table |
| D8 | Old keyword autoblog | Keep it separate. Fix it later (see §12) | Retire it |

---

## 4. Costs (from official price lists, checked 10 Dec 2026)

Opus 5.5 is $4 per million input tokens and $20 per million output tokens. Web search is $10 per 1,000 searches, and web fetch costs tokens only.

| Step | Per article (Opus 5.5) |
|---|---|
| Story selection (once per run, shared) | ~$0.05 per run |
| Research (≤5 searches, ≤4 page reads) | ~$0.15–0.30 |
| Writing | ~$0.10–0.15 |
| Fact-check | ~$0.08–0.12 |
| **Claude total** | **~$0.35–0.60** |
| Image (gpt-image-2) | your current OpenAI price per image (unchanged) |

| Articles/day | All Opus 5.5 | All Sonnet 5.5 | Haiku research + Sonnet write/check | **All Haiku 5.5** |
|---|---|---|---|---|
| 3 | ~$1.40/day (~$42/mo) | ~$0.70/day (~$21/mo) | ~$0.60/day (~$18/mo) | **~$0.20/day (~$6/mo)** |
| 5 | ~$2.30/day (~$70/mo) | ~$1.20/day (~$35/mo) | ~$1.00/day (~$30/mo) | **~$0.35/day (~$11/mo)** |
| 10 | ~$4.50/day (~$135/mo) | ~$2.30/day (~$68/mo) | ~$2.00/day (~$60/mo) | **~$0.70/day (~$21/mo)** |

Haiku 5.5 is $0.10 per million input tokens and $0.50 per million output tokens (prompts up to 100K tokens; $0.50/$2.50 above that, so web fetch is capped with `max_content_tokens` to stay under). On Haiku, most of the cost is the web searches themselves ($0.01 each).

- **mining.com RSS:** $0.
- **DataForSEO:** **not needed** (the RSS feed is complete). It's an optional extra later.
- **n8n:** $0 extra on your existing instance.
- The workflow **logs the real cost of every article** in the Sheet, calculated from the token counts the API returns, so after week 1 we replace these estimates with real numbers.
- **Safety net:** set a monthly spend limit in the Anthropic Console (Settings → Limits), e.g. $100.

---

## 5. Changes on the website (this repo)

All small and backward compatible: old posts keep working unchanged.

### 5.1 New optional front matter fields — `src/lib/posts.ts`
```yaml
kind: news                  # news | explainer (default explainer). Shows a "News" label
via:                        # who first reported it, credited and linked
  label: MINING.COM
  url: https://www.mining.com/...
ai_assisted: true           # shows the transparency note (5.2)
tickers: ["ASX:EVN", "TSX:IVN"]   # optional, also added to keywords/JSON-LD
```
Parse them like `keywords` (lists or comma strings), and type them on `Post`.

### 5.2 Article page — `src/components/Article.tsx` and `briefings/[slug]/page.tsx`
- A small **"News"** label next to the desk name when `kind: news`.
- A credit line under the sources: *"First reported by [MINING.COM](url). Market Beacon checked the details against the sources below."*
- A transparency note when `ai_assisted: true`: *"This briefing was researched and drafted with AI assistance, checked against the listed sources and reviewed under our editorial policy."* (Honest, it builds reader trust, and it is in line with Google's guidance on AI content.)
- JSON-LD: add `isBasedOn` (the MINING.COM URL) and `about` entries for tickers. The `citation` from sources already exists.

### 5.3 Recent-posts feed for the robot — new `src/app/api/posts/recent/route.ts`
`GET /api/posts/recent` returns the last 60 published posts as JSON (title, url, slug, desk, date, keywords, tickers). It's cached for 10 minutes. n8n uses it to:
1. avoid writing about something we already covered,
2. add 1–2 relevant **internal links** in each article (good for SEO),
3. avoid slug collisions.

### 5.4 Private draft preview — new `src/app/preview/[slug]/page.tsx`
- `/preview/<slug>?key=<PREVIEW_KEY>` renders a draft exactly as it will look live.
- It's `noindex`, uses a server-side key check (Vercel env var `PREVIEW_KEY`), and returns 404 without the key.
- `robots.ts` gets a disallow for `/preview/`.
- The run email links to this page **and** to the post in /admin, so you can read it and then approve it (set Draft off → Publish).

### 5.5 CMS — `public/admin/config.yml`
Add the new fields (Kind select, Via object, AI-assisted toggle, Tickers list) so you can edit them in /admin.

### 5.6 Editorial policy — `src/app/(site)/about/page.tsx` (new section "How we use AI")
Describe the process in plain words: AI drafts, the sources are checked, editors review, and corrections can be sent through /contact. This supports E-E-A-T and makes the transparency note link somewhere real.

### 5.7 Optional (phase 3): Google News sitemap — `src/app/news-sitemap.xml/route.ts`
Posts from the last 48 hours in news-sitemap format, referenced from `robots.ts`. It helps fast indexing of news items.

**Site acceptance check:** `npx tsc --noEmit` and `next build` pass. An old post renders unchanged. A sample news post renders the label, the credit line, the note and the JSON-LD. `/api/posts/recent` returns valid JSON. `/preview/x` returns 404 without the key and the draft with it. Then verify live after the Vercel deploy.

---

## 6. The n8n workflow, node by node

Built by a script in this repo (`automation/mining-news/build-workflow.mjs`), like the current autoblog, so it's versioned and regenerable. **You import one JSON file** (`automation/mining-news/n8n-mining-news.json`) and attach 4 credentials.

### Credentials it uses
| Credential | Type in n8n | Already exists? |
|---|---|---|
| Anthropic API key | "Anthropic API" (or a Header Auth with `x-api-key`) | **New:** create the key in the Anthropic Console |
| GitHub | githubApi "leadmakerAgency github" | yes |
| OpenAI (images) | openAiApi "Mark OpenAI Key" | yes |
| Google Sheets | "Lead Agency Spreadsheet" | yes |
| Email (summary and error alerts) | Gmail (OAuth2) | **Decided:** Gmail node |

Every Claude call is a plain **HTTP Request** node to `https://api.anthropic.com/v1/messages` with these headers:
- `anthropic-version: 2026-10-21`
- `anthropic-beta: server-side-fallback-2026-07-01`

The body sets `"fallbacks": "default"`, so if Opus declines a request it's retried on a fallback model automatically. The timeout is 300 s, with retry on fail 3× and 15 s waits (covers 429/529/5xx).

### Section A: Intake
| # | Node | What it does |
|---|---|---|
| A1 | **Schedule Trigger** | Daily 19:00 UTC. A **Manual Trigger** is also wired in, for tests |
| A2 | **Config** (Set) | `MODEL_SELECT`, `MODEL_RESEARCH`, `MODEL_WRITE`, `MODEL_CHECK` (each `claude-haiku-5-5` / `claude-sonnet-5-5` / `claude-opus-5-5`; the refusal fallback is only sent for Sonnet/Opus, because Haiku 5.5 has none), `MAX_ARTICLES=3`, `DRAFT=true`, `LOOKBACK_HOURS=30`, `SITE=https://www.marketbeaconreport.com`, `PREVIEW_KEY=…`, `NOTIFY_EMAIL=…`. **All tuning happens here** |
| A3 | **RSS Read** | `https://www.mining.com/feed/` (about 36 items, ~3–4 days) |
| A4 | **Code: Clean feed** | Keeps items published within LOOKBACK_HOURS. Makes the URL canonical (drops query strings and trailing `-2`, `-3` reposts). Turns `content:encoded` HTML into plain text and records the word count and categories. Drops items under 120 words and the "Education" category |
| A5 | **Sheets: Read log** | Reads all rows of "Mining news log" |
| A6 | **Code: Drop seen** | Removes any item whose canonical URL is in the log, and near-duplicate titles (same story re-posted) |
| A7 | **HTTP: Our recent posts** | `GET {SITE}/api/posts/recent` |
| A8 | **IF: anything new?** | No → log "nothing new" and stop quietly |

### Section B: Pick the stories
| # | Node | What it does |
|---|---|---|
| B1 | **HTTP: Claude — Select** | Input: the candidate list (title, categories, first ~150 words each) plus our recent post titles. Effort `low`. **Structured JSON output** (schema below) |
| B2 | **Code: Split picks** | Takes the top `MAX_ARTICLES` picks as items. Writes *all* candidates to the log as `selected` / `skipped: <reason>` so they're never re-judged tomorrow |
| B3 | **Sheets: Append log rows** | — |

Selection rules in the prompt:
- **Prefer:** listed companies (ASX, TSX/TSXV, NYSE, LSE, Frankfurt), deals and M&A, production and resource updates, critical-minerals policy (US, Canada, Germany/EU, Australia), metal price moves with a clear driver.
- **Skip:** opinion pieces, sponsored or advertorial items, event listings, stories with no investor angle, anything our last 60 posts already covered.

### Section C: For each picked story (Loop Over Items, 1 at a time)
| # | Node | What it does |
|---|---|---|
| C1 | **HTTP: Claude — Research** | Tools: `web_search_20260318` (max_uses 5) and `web_fetch_20260318` (max_uses 4). Effort `medium`. Input: the MINING.COM item text, **labelled as a tip only**. Job: find the primary source (company release on its own site, ASX/SEDAR+/SEC filing, government release) plus one more independent source, and return a **research brief** (format below) |
| C2 | **IF: paused?** | If `stop_reason = pause_turn` (a long search), append the reply and call C1 again. Capped at 3 resumes |
| C3 | **Code: Collect brief** | Joins the text blocks and collects every URL Claude actually opened or cited. Sums the token usage |
| C4 | **IF: verified?** | If the brief says `VERDICT: INSUFFICIENT` (no primary source found) → log `skipped: unverified` → next story. **We never publish what we couldn't verify** |
| C5 | **HTTP: Claude — Write** | No tools. Effort `high`. Input: brief, house style, desk rules, recent posts (for 1–2 internal links), today's date. **Structured JSON output** (schema below). The MINING.COM text is **not** given to the writer, so it can't echo their wording |
| C6 | **Code: Originality check** | Compares the draft with the MINING.COM text. It fails if any run of **12+ identical words** appears, or if more than **3% of 8-word sequences** are shared (direct quotes in quotation marks are excluded). On fail → one rewrite attempt via C5 with the offending passages listed. If it still fails → log `skipped: originality` |
| C7 | **HTTP: Claude — Fact-check** | Effort `high`. Input: brief plus article. It checks every number, name, date and ticker against the brief, and checks there's no advice or prediction language and no em dashes. **Structured JSON output**: pass/fail, a list of problems and a corrected body |
| C8 | **IF: fact-check** | `pass` → use the article. `fixed` → use `corrected_body`. `fail` (problems it couldn't fix) → save as **draft** with a `review_note`, even in auto-publish mode |
| C9 | **Code: Slug** | Builds the slug from the title and adds `-2` if it clashes with a recent post |
| C10 | **HTTP: OpenAI image** | `gpt-image-2` from the writer's `image_brief` plus our existing photo-editor style rules (no text, no logos, no real people) |
| C11 | **Convert to File → Code: image path → GitHub: upload image** | Same as the current autoblog |
| C12 | **Code: Build post** | Writes the front matter + body (format in §7). `draft` comes from Config (or is forced true by C8) |
| C13 | **GitHub: create post file** | `content/posts/YYYY-MM-DD-slug.md`, commit "News: <title>" |
| C14 | **Code: Cost** | Turns the token usage (input, cache reads/writes, output, web searches) into dollars at Config prices |
| C15 | **Sheets: Update log row** | Status `published` / `draft`, post path, live or preview URL, primary source URL, cost |

### Section D: After the loop
| # | Node | What it does |
|---|---|---|
| D1 | **Code: Summary** | One email body: each story with its title, status, preview link, /admin link and cost, plus skipped stories with reasons and the run total |
| D2 | **Send Email** | To `NOTIFY_EMAIL` |

### Section E: Error workflow (separate small workflow)
**Error Trigger → Send Email** with the failing node and message. It's set as the main workflow's error workflow in Settings, so a silent stop (like the old autoblog's) can't happen unnoticed.

---

## 7. Formats and schemas

### 7.1 Selection output (B1)
```json
{ "picks": [ { "url": "...", "why_it_matters": "...", "angle": "...", "desk": "mining",
               "companies": ["..."], "tickers": ["TSX:XXX"], "priority": 1 } ],
  "skipped": [ { "url": "...", "reason": "..." } ] }
```

### 7.2 Research brief (C1, plain text, fixed headings)
```
STORY: one-line summary
PRIMARY SOURCE: <url> (what it is, publish date)
FACTS:
- <fact with number/date> [source: <url>]
- ...
CONTEXT: 2–4 background facts with sources (price history, project stage, company size)
TICKERS: ...
SOURCES: <label> | <url>   (one per line, only pages actually opened)
VERDICT: VERIFIED | INSUFFICIENT  (+ one-line reason)
```
(Plain text on purpose: web search returns citations, and the API's JSON mode can't be combined with citations. The writer step converts it to JSON.)

### 7.3 Article output (C5)
```json
{ "title": "sentence case, 45–80 chars",
  "preview": "1–2 sentence dek, ≤ 220 chars",
  "body_markdown": "…house style, includes one '> **The number:** …' and ends with '## What we're watching'…",
  "keywords": ["5–8 search phrases"],
  "tickers": ["ASX:EVN"],
  "sources": [ { "label": "Company release, 10 Dec 2026", "url": "https://..." } ],
  "image_brief": "literal scene for the photo, no text/logos/people" }
```

### 7.4 Fact-check output (C7)
```json
{ "result": "pass | fixed | fail",
  "problems": [ { "claim": "...", "issue": "...", "fix": "..." } ],
  "corrected_body_markdown": "..." }
```

### 7.5 Post file (C12)
```yaml
---
title: "BHP secures labour deal at Chile's Spence copper mine"
slug: bhp-spence-labour-deal-copper
date: 2026-12-10T19:04:12Z
draft: true
desk: mining
kind: news
preview: "..."
keywords: ["BHP Spence mine", "Chile copper strike", ...]
tickers: ["ASX:BHP", "NYSE:BHP"]
ai_assisted: true
via:
  label: MINING.COM
  url: https://www.mining.com/bhp-secures-labour-deal-at-chiles-spence-copper-mine/
photo:
  image: /images/posts/bhp-spence-labour-deal-copper-12345.jpg
  alt: "..."
  caption: "AI-generated illustration."
sources:
  - label: "BHP media release, 10 Dec 2026"
    url: https://www.bhp.com/...
---
```

### 7.6 Writing rules for news (on top of the existing house style)
- 450–800 words (news is shorter than the explainers).
- First paragraph: what happened, who, how much and when, with an **exact date** ("on 10 December"), never "today" or "this week".
- One `> **The number:**` callout with the key figure from the primary source.
- A section explaining **why it matters to investors** (the angle from B1) and, where useful, 1–2 internal links to our existing posts.
- Ends with `## What we're watching`.
- Every number must appear in the research brief. Short direct quotes (≤ 25 words) only from primary sources, attributed.
- **No** buy/sell/hold, no price targets or predictions, no em dashes, British spelling, US$/C$/A$/€ before numbers.

---

## 8. Files we'll add to the repo

```
automation/mining-news/
  PLAN.md                    ← this document
  README.md                  ← import + credential steps for n8n (with screenshots list)
  build-workflow.mjs         ← generates the n8n JSON
  n8n-mining-news.json       ← THE FILE YOU IMPORT
  n8n-mining-news-errors.json← error-alert workflow
  prompts/select.md  research.md  write.md  factcheck.md  image.md
  schemas.mjs                ← the JSON schemas in §7
  test-run.mjs               ← local dry run: same prompts, writes results to a local folder, publishes nothing
src/app/api/posts/recent/route.ts
src/app/preview/[slug]/page.tsx
src/app/news-sitemap.xml/route.ts      (phase 3)
+ edits: src/lib/posts.ts, src/components/Article.tsx, src/app/(site)/briefings/[slug]/page.tsx,
         src/app/robots.ts, src/app/(site)/about/page.tsx, public/admin/config.yml
```

The prompts live in their own files, so tuning the writing style is an edit plus a rebuilt JSON, with no node fiddling.

---

## 9. Implementation phases

### Phase 0: Setup (you, ~15 minutes)
1. Anthropic Console: create an API key for "Market Beacon n8n" and **set a monthly spend limit**.
2. Tell me: where your n8n runs (n8n Cloud or self-hosted) and its version (Settings → About). Node versions in the JSON must match it.
3. Connect the Gmail account that sends the summaries and choose the address they go to.
4. Confirm or change decisions D1–D8.
5. Add the Vercel env var `PREVIEW_KEY` (a long random string; I'll generate one for you) in Vercel → Project → Settings → Environment Variables.

### Phase 1: Website changes (me, then live)
1. Pull, then implement §5.1–5.6.
2. Run the typecheck and build, and test locally (old post unchanged, sample news post, API, preview).
3. Commit and push. Vercel deploys. Verify live.
**Done when:** all of the §5 acceptance checks pass on the live site.

### Phase 2: Build and dry-run the workflow logic (me)
1. Write the prompts, schemas and `build-workflow.mjs`, then generate both JSON files.
2. `test-run.mjs`: run the real pipeline on **3 of today's stories** locally. It uses your API key through `ant auth login` or an `ANTHROPIC_API_KEY` env var you set yourself (never pasted into chat). Cost ≈ $1–2, with your OK first. Nothing is published; the output goes to a local folder for us to read together.
3. Tune the prompts until the 3 drafts pass: originality, facts, house style, and a credit line and sources present.
**Done when:** 3 test articles that you'd be happy to publish.

### Phase 3: Import into n8n (you + me)
1. Import `n8n-mining-news.json` and `n8n-mining-news-errors.json`, and attach the credentials (README walks through it).
2. Create the "Mining news log" tab (columns are listed in the README).
3. Click **Execute workflow** with `MAX_ARTICLES=1`, `DRAFT=true`.
4. Check: a commit appeared on GitHub, Vercel deployed, the post is hidden on the site, the preview link works, the log row and cost were written, the email arrived.
5. Activate the schedule.
6. (Optional) Add the Google News sitemap (§5.7).
**Done when:** one full scheduled run completes on its own.

### Phase 4: Two-week review period
- Each day: read the email, open the previews, approve in /admin (Draft off → Publish) or delete.
- Note anything you edit by hand, and I'll fold that into the prompts.
- At the end of week 1, compare the real cost (Sheet) with the estimate and decide Opus vs Sonnet.

### Phase 5: Go auto
- Set `DRAFT=false` in Config. Fact-check fails still go to drafts automatically.
- Weekly glance: the Sheet (skips, costs), Google Search Console (indexing, clicks on news posts).
- Monthly: review prompts, consider `MAX_ARTICLES` or a second daily run.

---

## 10. Safeguards (what stops bad posts going live)

| Risk | Safeguard |
|---|---|
| Copying MINING.COM's wording | Writer never sees their text. Automatic overlap check (C6). Our own headline. Credit link |
| Wrong numbers or invented facts | Primary-source research, "INSUFFICIENT → skip" (C4), fact-check pass (C7), every number must be in the brief |
| Financial advice or hype | House rules in the writer and fact-checker. The site adds the General advice warning automatically |
| Duplicate stories | Sheet log of every URL ever seen, canonical URLs, our recent posts given to the selector |
| Bad run publishing junk | Drafts for 2 weeks. Fact-check fail → draft. Error workflow emails you |
| Runaway cost | MAX_ARTICLES cap, max_uses on search/fetch, resume cap, Console spend limit, per-article cost in the Sheet |
| MINING.COM blocks or changes the feed | A3 failure → error email. The feed URL is one Config value; a second source can be added later (e.g. other mining RSS or DataForSEO Google News) |
| Google "scaled content" signals | 3 well-sourced originals a day (not dozens), transparency note, editorial policy, human review at the start |
| Commit clash with the CMS or the old autoblog | Each post is a new file. Commits are tiny and independent |

---

## 11. Monitoring

- **Google Sheet "Mining news log"**, one row per candidate story: `date_seen, canonical_url, mining_title, status (selected / skipped: reason / draft / published / failed), our_title, post_path, live_or_preview_url, primary_source, searches, input_tokens, output_tokens, cost_usd, run_id`.
- **Run email** after each run.
- **Error email** on any failure.
- **Anthropic Console:** usage page, as a cross-check of the Sheet costs.

---

## 12. Side note: the old keyword autoblog

It last posted on 1 December. Its first step takes the first Sheet row with `Used = No`, so **the most likely cause is that the keyword list ran out** (not confirmed). Check the Sheet: if every row says "Yes", add new keywords. That's separate from this project, but worth fixing so both run.

---

## 13. What I need from you to start

1. Answers to Phase 0, items 2–4 (n8n hosting and version, email method, decisions D1–D8, or "use the defaults").
2. A go-ahead for Phase 1 (website changes, pushed live; harmless to existing posts).
3. When we reach Phase 2: the API key available locally (`ant auth login` or `ANTHROPIC_API_KEY`), and your OK to spend ~$1–2 on the test run.
