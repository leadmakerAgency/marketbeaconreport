# Stocks and Technology news robots

Two n8n workflows that work like the mining robot, but find their stories in official company announcements.

| File | What it is |
|---|---|
| `n8n-source-test.json` | One free test: which sources open from your n8n server |
| `n8n-stocks-news.json` | Stocks, weekdays 06:00 New York time |
| `n8n-tech-news.json` | Technology, weekdays 07:00 New York time |
| `n8n-desk-news-errors.json` | Emails you when one of them fails |

## How a run works

1. Reads the SEC's list of the last business day: announcements that large listed companies must publish. Also reads the
   official feeds of the desk (central banks and statistics offices, or company newsrooms).
2. Removes sponsored items, items already used, and companies that belong to another desk.
3. Claude chooses the best stories, collects the facts and writes our own article.
4. A code check compares every figure in the article with the source. If one is not there, the next best story is used.
5. Image, GitHub, Google Sheet and email: the same steps as Mining.

If there is no good news, nothing is published and no email is sent.

## Setup

### Step 1: source test (free)
1. n8n → **Create workflow** → menu (three dots) → **Import from file** → `n8n-source-test.json`.
2. Open the **Sources** node and type your email between the quotes in the first line. It is only sent to the SEC, which asks for it.
3. Run it and open the **Result** node. The four SEC lines must say WORKS.

### Step 2: Google Sheet
Make two copies of the tab **Mining news log**, name them **Stocks news log** and **Tech news log**, and delete the rows
under the header.

### Step 3: error alert
Import `n8n-desk-news-errors.json`, choose your Gmail account, type your email in **To**, save (and activate it if n8n asks).

### Step 4: Stocks
1. Import `n8n-stocks-news.json`.
2. **Config** node: fill in `SEC_CONTACT` (your email), `PREVIEW_KEY` (same as in Mining) and `NOTIFY_EMAIL`.
3. Credentials, the same ones as in Mining: *Anthropic API key* in the 4 Claude nodes, *OpenAI*, *GitHub* in 2 nodes,
   *Google Sheets* in 4 nodes, *Gmail*. DataForSEO is not needed.
4. In the 4 Google Sheets nodes (*Read log* and the 3 *Log* nodes) choose your spreadsheet and the tab **Stocks news log**.
5. Workflow menu → **Settings** → **Error workflow** → *MBR desk news: error alert*.
6. **Execute workflow**. It makes 1 draft. Open it from the email, or in /admin.
7. Happy with it? Activate the workflow.

### Step 5: Technology
The same as step 4 with `n8n-tech-news.json` and the tab **Tech news log**. Start it when Stocks runs well.

### Step 6: go live
In **Config**, after you have seen about 5 good drafts: set `DRAFT: false` to publish without approval, and `MAX_ARTICLES: 3`
for up to 3 articles a day.

## Good to know

- **After importing a workflow again**, check Settings → Error workflow: n8n does not take that setting from the file.
- **Runs started by hand** can use the same day again. The log sheet and the website stop the same story from being used twice.
- **"figures not found in the source"** in the log means the number check stopped an article. That is the check doing its job.
- **"not enough facts"** means the announcement was too short for an article.
- Economic figures (inflation, jobs) come out at 08:30 New York time, after the run. They are covered the next morning.
- Metal and coal miners are left to the mining robot.

## Changing something

Settings such as the number of articles are in the **Config** node. For everything else, change the files here and rebuild:

- `desks.mjs`: sources, company size, schedule and topics of each desk
- `prompts/`: how Claude chooses, collects facts and writes
- `desk-lib.mjs`: reading the SEC and feeds, duplicates, number check
- `../mining-news/lib.mjs`: shared with Mining (writing request, post file, costs)

```
npm test         offline tests, no cost
npm run build    makes the n8n files again; then import them
```
