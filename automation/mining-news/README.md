# Market Beacon mining news robot

Runs every day at **19:00 UTC** in n8n:

1. **DataForSEO** returns the newest MINING.COM stories from Google News (headline, link, time, one-line summary).
2. The workflow takes the **newest 3 new stories plus 2 backups**. Sponsored stories are skipped; nothing else is
   filtered out.
3. For each, Claude Haiku 5.5 opens the MINING.COM article. If MINING.COM blocks it, Claude finds the same news on
   other sites (or the official announcement) instead.
4. Claude rewrites the facts as a Market Beacon briefing in its own words.
5. The **newest 3 that worked** get an image and are committed to GitHub; Vercel publishes them live about 2 minutes
   later. A story that cannot be read or rewritten is skipped and the next newest is used.

The full design and reasoning is in [PLAN.md](PLAN.md). This file is the setup and day-to-day guide.

## Files

| File | What it is |
|---|---|
| `n8n-mining-news.json` | **Import this into n8n.** The daily workflow (32 nodes). |
| `n8n-mining-news-errors.json` | **Import this too.** Emails you if the daily workflow fails. |
| `prompts/*.md` | What Claude is told at each step (research = get the facts, write = rewrite, image style). |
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
1. Create an account at dataforseo.com and add credit (US$50 minimum; this workflow uses about US$0.30 a month).
2. Dashboard → **API Access**: copy the **API login** and **API password** (not your sign-in password).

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
     Select it in the 3 nodes named *Claude: ...*.
   - **DataForSEO (API login)**: type *Basic Auth*, User = API login, Password = API password from step 3.
     Select it in *DataForSEO: Google News* (a plain HTTP Request node; no community package needed).
   - **Gmail**: the one you created in step 1. Select it in *Email summary*.
4. Open each of the 4 Google Sheets nodes (*Read log*, *Log: no facts*, *Log: write failed*, *Log: written*) and
   pick the Market Beacon spreadsheet; the tab is already set to *Mining news log*.
5. Open **Config** and fill `PREVIEW_KEY` (same value as Vercel) and `NOTIFY_EMAIL` (where the daily summary goes).
6. Workflow settings → Error workflow → **MBR mining news: error alert**. Save.

### 6. First test
For a safe first run, set `MAX_ARTICLES: 1` and `DRAFT: true` in **Config**, click **Run manually**, and read the
**Preview** link in the email. Then set `DRAFT: false` (the default), `MAX_ARTICLES: 3`, and **activate** the workflow.

## Every day

- Articles publish live automatically (`DRAFT: false`). The email lists each one with its live link.
- Stories that could not be read, or whose rewrite came out too close to the original wording, are skipped and logged
  in the Sheet with the reason; the next newest story is used instead. Unused backups are not logged and can be used
  on a later run.
- To go back to approving everything first, set `DRAFT: true` in **Config**.

## Settings (Config node)

| Setting | Default | Meaning |
|---|---|---|
| `MODEL_RESEARCH` / `MODEL_WRITE` | `claude-haiku-5-5` | Model for getting the facts and for the rewrite. `claude-sonnet-5-5` writes noticeably better for about 20x the price. |
| `MAX_ARTICLES` | 3 | Articles published per day: the newest stories that work. |
| `BACKUP_STORIES` | 2 | Extra stories tried in the same run, used when one of the newest fails. |
| `DRAFT` | false | `true` saves every article as a draft to approve in `/admin`. |
| `LOOKBACK_HOURS` | 30 | Only feed items newer than this. |
| `MAX_SEARCHES` / `MAX_FETCHES` | 3 / 3 | Per story. Searches are only used when the article itself cannot be opened (US$0.01 each). |
| `PREVIEW_KEY`, `NOTIFY_EMAIL` | empty | See setup. Emails are sent from the Gmail account connected in n8n. |

## Cost (all Haiku 5.5)

Not measured yet for this version. Expected: about **US$0.01 to 0.05 per story** tried (more when the article has to be
found elsewhere by search), 5 stories a day, so roughly **US$0.10 to 0.25 a day** for Claude. The DataForSEO story search adds about US$0.01 a day (one Google News search), plus the gpt-image-2 image per article on the OpenAI key. The real cost of every story is in the
Sheet's `cost_usd` column and in the daily email.

## How it avoids duplicates and copying

- A story is skipped if its URL is in the Sheet, already credited on a site post (`via` link from `/api/posts/recent`),
  or in the workflow's own memory; near-identical headlines and titles similar to our recent posts are skipped too.
- The writer never sees the original article text, only fact notes taken from it.
- An originality check compares the article with every page Claude read: any 12-word identical run, or more than 3%
  shared 8-word phrases (quotes excluded), skips the story and the next one is used.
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
