# Market Beacon mining news robot

Runs every day at **19:00 UTC** in n8n. It asks **DataForSEO** for the newest MINING.COM stories in Google News
(headline, link, time and a short snippet; MINING.COM's own feed blocks servers, so the workflow never contacts
MINING.COM), lets Claude Haiku 5.5 pick the best new stories, researches each story **from primary sources** (company releases, regulators, exchanges; MINING.COM itself is
blocked), writes an **original** Market Beacon briefing, fact-checks it, makes an image, and commits the post to
GitHub. Vercel then publishes it (or keeps it as a draft for you to approve).

The full design and reasoning is in [PLAN.md](PLAN.md). This file is the setup and day-to-day guide.

## Files

| File | What it is |
|---|---|
| `n8n-mining-news.json` | **Import this into n8n.** The daily workflow (37 nodes). |
| `n8n-mining-news-errors.json` | **Import this too.** Emails you if the daily workflow fails. |
| `prompts/*.md` | What Claude is told at each step (pick, research, write, fact-check, image style). |
| `schemas.mjs` | The JSON shapes Claude must answer in. |
| `lib.mjs` | All the logic (feed parsing, dedupe, requests, originality check, post file, cost). |
| `build-workflow.mjs` | Rebuilds the two JSON files from the files above. |
| `test-logic.mjs`, `test-workflow.mjs` | Offline tests, free. |
| `test-run.mjs` | Real Claude dry run on today's stories; publishes nothing; costs a few cents. |

Never edit the code inside the n8n Code nodes. Change the files here, run `npm run build`, and re-import.
The only node meant to be edited in n8n is **Config**.

## One-time setup

### 1. Vercel: preview key
Drafts can be read at `/preview/<slug>?key=...` before they go live. Add an environment variable in
Vercel → marketbeaconreport → Settings → Environment Variables:

- Name `PREVIEW_KEY`, value: a long random string (at least 16 characters; for example run
  `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`), environment Production.
- Redeploy once (Deployments → latest → Redeploy) so the site picks it up.

### 2. Anthropic API key
In the Anthropic Console (console.anthropic.com): create an API key for this workflow, and under
Settings → Limits set a **monthly spend limit** (US$20 is plenty; expected spend is about US$6 a month).

### 3. DataForSEO
1. Create an account at dataforseo.com and add credit (US$50 minimum; this workflow uses about US$0.10 a month).
2. Dashboard → **API Access**: copy the **API login** and **API password** (not your sign-in password).
3. In n8n, the **DataForSEO** node must be available (search "DataForSEO" in the node panel; if n8n offers to
   install it, accept, or install `n8n-nodes-dataforseo` under Settings → Community nodes).

### 4. Google Sheet log
In the existing Market Beacon spreadsheet add a tab named exactly **Mining news log** with this header row (row 1):

```
date_seen	canonical_url	source_title	status	reason	our_title	post_path	link	preview_url	admin_url	primary_source	searches	input_tokens	output_tokens	cost_usd	run_id
```

(Tab-separated, so you can paste it into A1 and it fills 16 columns.)

### 5. Import into n8n
1. Workflows → Import from file → `n8n-mining-news-errors.json`. Open **Email the error**, under Credential choose
   **Create new → Gmail OAuth2** and sign in with the Gmail account that should send the alerts. Fill **To**. Save.
2. Workflows → Import from file → `n8n-mining-news.json`.
3. Credentials. GitHub, OpenAI and Google Sheets reuse the ones the keyword autoblog already uses. Create these:
   - **Anthropic API key**: type *Header Auth*, Name `x-api-key`, Value = the API key from step 2.
     Select it in the 5 nodes named *Claude: ...*.
   - **DataForSEO account**: type *DataForSEO API*, with the API login and password from step 3.
     Select it in *DataForSEO: Google News*.
   - **Gmail**: the one you created in step 1. Select it in *Email summary*.
4. Open each of the 5 Google Sheets nodes (*Read log*, *Log: not selected*, *Log: unverified*, *Log: write failed*,
   *Log: written*) and pick the Market Beacon spreadsheet; the tab is already set to *Mining news log*.
5. Open **Config** and fill `PREVIEW_KEY` (same value as Vercel) and `NOTIFY_EMAIL` (where the daily summary goes).
6. Workflow settings → Error workflow → **MBR mining news: error alert**. Save.

### 6. First test (safe)
In **Config** set `MAX_ARTICLES: 1` and keep `DRAFT: true`. Click **Run manually**. After 3 to 6 minutes you should get:
- a new commit in GitHub (`News: ...`) with a `draft: true` post and its image,
- a row in the Sheet,
- an email with a **Preview** link and an **Open in /admin to approve** link.

Read the preview. If it is good, set `MAX_ARTICLES` back to 3 and **activate** the workflow.

## Every day

- Drafts: open the email, read each **Preview**, then in `/admin` either untick *Draft* and publish, edit it, or
  delete it. Nothing goes live while `DRAFT: true`.
- When you trust the output (about 2 weeks of drafts is a good test), set `DRAFT: false`. Posts that fail the fact-check
  or the originality check, or miss the house format, **always stay as drafts**, with the reason in the email and in a
  `# review:` line in the post's front matter.

## Settings (Config node)

| Setting | Default | Meaning |
|---|---|---|
| `MODEL_SELECT` / `MODEL_RESEARCH` / `MODEL_WRITE` / `MODEL_CHECK` | `claude-haiku-5-5` | Model per step. `claude-sonnet-5-5` writes noticeably better for about 20x the price (~US$1.40/article). |
| `MAX_ARTICLES` | 3 | Most stories per day. |
| `DRAFT` | true | Save as drafts instead of publishing. |
| `LOOKBACK_HOURS` | 30 | Only feed items newer than this. |
| `MAX_SEARCHES` / `MAX_FETCHES` | 4 / 3 | Research budget per story (search US$0.01 each). |
| `PREVIEW_KEY`, `NOTIFY_EMAIL` | empty | See setup. Emails are sent from the Gmail account connected in n8n. |

## Cost (all Haiku 5.5)

About **US$0.05 to 0.08 per article** (research searches are most of it), so about **US$0.20 a day / US$6 a month**
for 3 articles. The DataForSEO story search adds about US$0.002 a day (one Google News search), plus the gpt-image-2 image per article on the OpenAI key. The real cost of every story is in the
Sheet's `cost_usd` column and in the daily email.

## How it avoids duplicates and copying

- A story is skipped if its URL is in the Sheet, already credited on a site post (`via` link from `/api/posts/recent`),
  or in the workflow's own memory; near-identical headlines and titles similar to our recent posts are skipped too.
- The writer never sees MINING.COM's text, only the research brief built from primary sources.
- An originality check compares the article with the MINING.COM snippet DataForSEO returns: any 12-word identical run, or more than 3% shared
  8-word phrases (quotes excluded), keeps it as a draft.
- Sources listed in the post must be pages the research step actually opened or found; invented links are dropped.
- Each post credits *First reported by MINING.COM* and carries the AI-assisted note.

## Local tests

```powershell
cd automation\mining-news
npm install
npm test            # offline: feed parsing, logic, and a full simulated run of the n8n code
npm run build       # rebuild the two n8n JSON files after changing prompts or lib.mjs
```

Real dry run with Claude (no publishing; writes the articles to `.dry-run\`). It uses the real DataForSEO search
when `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` are set, otherwise the MINING.COM feed (which works from a home
connection, not from servers):

```powershell
ant auth login        # or set ANTHROPIC_API_KEY
node test-run.mjs --max 2
```
