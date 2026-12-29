// Offline checks (no API calls, no cost): node test-logic.mjs
import fs from "node:fs";
import assert from "node:assert/strict";
import * as D from "./desk-lib.mjs";
import * as L from "../mining-news/lib.mjs";
import { DESKS } from "./desks.mjs";

// ---- days and daily list ----
assert.deepEqual(D.secDays(Date.parse("2026-12-28T11:00:00Z"), 3).map((d) => d.ymd), ["20261225", "20261224", "20261223"], "Monday looks at Friday first");
assert.ok(D.secDays(Date.parse("2027-01-04T11:00:00Z"), 1)[0].url.endsWith("/2027/QTR1/form.20270101.idx"));
const index = `Form Type   Company Name   CIK   Date Filed  File Name
8-K              CAPITAL ONE FINANCIAL CORP                                    927628      20261221    edgar/data/927628/0001193125-26-504393.txt
8-K/A            CAPITAL ONE FINANCIAL CORP                                    927628      20261221    edgar/data/927628/0001193125-26-504394.txt
8-K              CARS.COM INC.                                                 1683606     20261221    edgar/data/1683606/0001193125-26-504395.txt
6-K              AC Immune SA                                                  1651625     20261221    edgar/data/1651625/0001651625-26-000029.txt
10-Q             OTHER CORP                                                    1           20261221    edgar/data/1/0000000001-26-000029.txt`;
const rows = D.parseSecIndex(index);
assert.deepEqual(rows.map((r) => [r.form, r.cik]), [["8-K", 927628], ["8-K", 1683606], ["6-K", 1651625]], "corrections and other forms left out");
const companies = D.companyMap({ fields: ["cik", "name", "ticker", "exchange"], data: [[927628, "CAPITAL ONE FINANCIAL CORP", "COF", "NYSE"], [927628, "CAPITAL ONE FINANCIAL CORP", "COF-PI", "NYSE"], [1651625, "AC Immune SA", "ACIU", "Nasdaq"], [5, "x", "X", "NYSE"], [1683606, "CARS.COM INC.", "CARS", "NYSE"]] });
assert.equal(companies.get(927628).ticker, "NYSE:COF");
const short = D.shortlistFilings(rows, companies, { companyRankMax: 3, foreignRankMax: 3, maxFilings: 10 });
assert.deepEqual(short.map((s) => s.cik), [927628, 1651625], "too small companies left out, largest first");
assert.ok(short[0].url.endsWith("0001193125-26-504393-index.htm"));
assert.equal(D.companyMap({ error: { message: "403" } }).size, 0, "a failed company list is empty, not a crash");

// ---- filing page ----
const page = `<div>Accepted</div><div>2026-12-21 08:06:14</div><div>Item 8.01: Other Events<br>Item 9.01: Financial Statements</div>
<table><tr><td>1</td><td>8-K</td><td><a href="/ix?doc=/Archives/a/d8k.htm">d8k.htm</a></td><td>8-K</td><td>48553</td></tr>
<tr><td>2</td><td>EX-99.1</td><td><a href="/Archives/a/dex991.htm">dex991.htm</a></td><td>EX-99.1</td><td>21097</td></tr></table>SIC : <b>6021</b> National Commercial Banks`;
assert.deepEqual(D.parseFilingPage(page), { sic: 6021, accepted: "2026-12-21T08:06:14", items: ["8.01", "9.01"], exhibits: [{ type: "EX-99.1", url: "https://www.sec.gov/Archives/a/dex991.htm", size: 21097 }] });
assert.equal(D.pickReleases([short[0]], [page], "stocks").length, 1);
assert.equal(D.pickReleases([short[0]], [page], "tech").length, 0, "a bank is not a tech story");
assert.equal(D.pickReleases([short[0]], [page.replace("Item 8.01", "Item 5.07")], "stocks").length, 0, "vote results are not news");
assert.equal(D.pickReleases([short[0]], [""], "stocks").length, 0, "a page that did not open is skipped");

// ---- desks ----
for (const [sic, sym, desk] of [[3674, "NVDA", "tech"], [7372, "MSFT", "tech"], [5961, "AMZN", "tech"], [1000, "FCX", "mining"], [1040, "NEM", "mining"], [1311, "XOM", "stocks"], [6021, "JPM", "stocks"], [3711, "TSLA", "stocks"], [7389, "V", "stocks"], [4813, "T", "tech"]]) assert.equal(D.deskOf(sic, sym), desk, sym);

// ---- press release text ----
const release = "<DOCUMENT>\n<TYPE>EX-99.1\n<SEQUENCE>2\n<FILENAME>dex991.htm\n<TEXT>\n<html><head><title>EX-99.1</title></head><body><p>Exhibit 99.1</p><p>FOR IMMEDIATE RELEASE</p><p>1680 Capital One Drive, McLean, VA 22102</p><p>Travis Bullard Pat Uotila</p><p>Sanofi and Cheplapharm announce the signing of</p><p>their partnership</p><p>December 21, 2026</p></body></html>";
assert.equal(D.releaseTitle(D.releaseText(release)), "Sanofi and Cheplapharm announce the signing of their partnership");
assert.equal(D.subjectLine("National Stock Exchange\nDear Sir/Madam,\nSub: Disclosure under Regulation 30 of the Listing Regulations \u2013 Resignation of Chief Executive Officer\nWe would like to inform"), "Resignation of Chief Executive Officer");
assert.equal(D.subjectLine("Sanofi and Cheplapharm announce the signing\nResults: up 5%"), "");
assert.ok(D.releaseText("<p>for &#128;3 billion, &euro;1 billion and &pound;2 million</p>").includes("\u20ac3 billion, \u20ac1 billion and \u00a32 million"), "currency signs kept");
assert.equal(D.niceName("CAPITAL ONE FINANCIAL CORP"), "Capital One Financial");
assert.equal(D.niceName("Dell Technologies Inc."), "Dell Technologies");

// ---- feeds ----
const rss = `<rss><item><title><![CDATA[Fed issues statement]]></title><link><![CDATA[https://www.federalreserve.gov/a.htm]]></link><pubDate>Wed, 9 Dec 2026 19:00:00 GMT</pubDate></item></rss>`;
const atom = `<feed><entry><title>Consumer Price Index, November 2026</title><link rel="alternate" href="https://www150.statcan.gc.ca/a.htm?utm_source=rss"/><updated>2026-12-15T08:30:00-05:00</updated></entry><entry><title>Energy statistics</title><link href="https://www150.statcan.gc.ca/b.htm"/><updated>2026-12-15T08:30:00-05:00</updated></entry></feed>`;
assert.equal(D.parseFeed(rss, { label: "Fed" })[0].url, "https://www.federalreserve.gov/a.htm");
assert.deepEqual(D.parseFeed(atom, { label: "StatCan", only: "consumer price" }).map((s) => [s.url, s.published]), [["https://www150.statcan.gc.ca/a.htm", "2026-12-15T13:30:00.000Z"]]);

// ---- duplicates ----
const now = Date.parse("2026-12-22T11:00:00Z");
const mk = (kind, title, url, extra = {}) => ({ kind, title, url, canonical: url, published: "2026-12-21T21:00:00Z", text: "", tickers: [], label: "x", ...extra });
const pay = "Paychex Reports Second Quarter Fiscal 2027 Results", dar = "Darden Restaurants Reports Fiscal 2027 Second Quarter Results";
assert.ok(L.similarTitles(pay, dar), "the mining rule would have dropped one of these");
const list = D.buildCandidates([
  mk("sec", pay, "https://sec/1"), mk("sec", dar, "https://sec/2"), mk("sec", pay, "https://sec/3"), mk("sec", "Old one we have", "https://sec/4"),
  mk("feed", "Sponsored: great chips", "https://f/1"), mk("feed", "Old feed news", "https://f/2", { published: "2026-12-10T00:00:00Z" }), mk("feed", "Nvidia opens a new plant", "https://f/3"),
], { now, seenUrls: ["https://sec/4"] });
assert.deepEqual(list.map((s) => s.url), ["https://sec/1", "https://sec/2", "https://f/3"], "both results kept; same release, used, sponsored and old left out");
assert.equal(D.feedLookback(Date.parse("2026-12-28T11:00:00Z")), 84, "Monday includes the weekend");

// ---- number check ----
const src = "Net sales were $5,214 (in millions), up 12.4% from $4,639. Adjusted earnings were $1.35 per share. The company bought back 2.5 million shares and has seven plants. Forecast: $21.0 billion to $21.4 billion for fiscal 2027.";
const check = (body, d = "2026-12-21T00:00:00Z") => D.unknownNumbers({ title: "", preview: "", body_markdown: body }, src, d);
assert.deepEqual(check("Sales rose 12.4% to US$5.2 billion from US$4.6 billion on 21 December 2026. Adjusted earnings were US$1.35 a share. It bought back 2.5 million shares. Forecast: US$21 billion to US$21.4 billion for fiscal 2027, with 3 risks."), []);
assert.deepEqual(check("Sales rose 12%, to more than US$5,200 million."), [], "rounding is fine");
assert.deepEqual(check("Sales rose 14.2% to US$5.3 billion."), ["14.2%", "5.3 billion"], "changed figures are caught");
assert.deepEqual(check("Earnings were US$1.53 a share."), ["1.53"], "swapped digits are caught");
assert.deepEqual(check("The deal closes in 2028."), ["2028"], "an invented year is caught");
assert.deepEqual(check("It has 7 plants. See [the release](https://www.sec.gov/123456/999.htm)."), [], "links are not figures");
assert.deepEqual(D.checkedTickers(["NYSE:COF", "NYSE:CARS", "NYSE:ZZZ"], { tickers: ["NYSE:COF"] }, "Cars.com Inc. (NYSE: CARS) said"), ["NYSE:COF", "NYSE:CARS"]);

// ---- prompts: every placeholder is filled ----
for (const desk of Object.values(DESKS)) for (const p of ["choose", "facts", "write"]) {
  const cfg = { prompts: { [p]: fs.readFileSync(new URL(`prompts/${p}.md`, import.meta.url), "utf8") }, MAX_ARTICLES: 1, BACKUP_STORIES: 2 };
  const text = p === "choose" ? D.chooseRequest(cfg, desk, [], {}).system : p === "facts" ? D.factsRequest(cfg, desk, mk("sec", "t", "u")).system : D.writePrompt(cfg, desk);
  assert.ok(!/\{\{|undefined/.test(text), `${desk.desk} ${p}`);
}

// ---- Mining is unchanged: the library inside the live mining workflow and the current lib.mjs give the same results ----
{
  const wf = JSON.parse(fs.readFileSync(new URL("../mining-news/n8n-mining-news.json", import.meta.url), "utf8"));
  const js = wf.nodes.find((n) => n.name === "Build post file").parameters.jsCode;
  const old = new Function(js.slice(0, js.indexOf("// ---- end of shared library ----")) + "\nreturn { buildPost, summaryHtml, checkedSources, canonicalUrl, researchRequest };")();
  const article = { title: "BHP agrees a wage deal: “three years”", preview: "p", body_markdown: "Body.\n\n> **The number:** 3.", keywords: ["a"], tickers: ["ASX:BHP"], image_brief: "a mine", sources: [{ label: "BHP", url: "https://bhp.com/x" }] };
  const post = { article, story: { url: "https://www.mining.com/x/" }, slug: "s", date: "2026-12-10T19:00:00Z", draft: false, imagePath: "public/images/posts/s-1.jpg", reviewNote: "n" };
  assert.equal(L.buildPost(post), old.buildPost(post), "mining post file unchanged");
  const r = [{ our_title: "t", status: "published", link: "l", canonical_url: "c", source_title: "s", cost_usd: 0.01 }];
  assert.equal(L.summaryHtml(r, r, 0.02), old.summaryHtml(r, r, 0.02), "mining email unchanged");
  const deskPost = L.buildPost({ ...post, desk: "stocks", via: { label: "Capital One Financial", official: true } });
  assert.ok(/\ndesk: stocks\n/.test(deskPost) && deskPost.includes('via:\n  label: "Capital One Financial"\n  url: "https://www.mining.com/x/"\n  official: true\n'));
}
assert.deepEqual(D.parseFeed("<rss><item><title>News</title><link>https://x.com/a</link><pubDate>Mon, 21 Dec 2026 15:00:00 GMT</pubDate></item></rss>", { label: "Google", ticker: "NASDAQ:GOOGL" })[0].tickers, ["NASDAQ:GOOGL"]);
console.log("all desk logic checks passed");
