// Tries several DataForSEO searches and reports which one finds fresh MINING.COM stories, and what each costs.
// Reads DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD from the environment or from ./.env (never committed).
//   node dfs-probe.mjs
import fs from "node:fs";
import { parseDataForSeoNews, describeDataForSeo } from "./lib.mjs";

const envFile = new URL("./.env", import.meta.url);
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*"?([^"\r\n]*)"?\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}
const { DATAFORSEO_LOGIN: login, DATAFORSEO_PASSWORD: password } = process.env;
if (!login || !password) {
  console.log("Set DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD (environment or automation/mining-news/.env).");
  process.exit(1);
}
const auth = "Basic " + Buffer.from(`${login}:${password}`).toString("base64");

const tries = [
  { name: "news: mining.com, past day", path: "news", body: { keyword: "mining.com", search_param: "&tbs=qdr:d" } },
  { name: "news: mining.com, no filter", path: "news", body: { keyword: "mining.com" } },
  { name: "news: mining.com, newest first", path: "news", body: { keyword: "mining.com", search_param: "&tbs=sbd:1" } },
  { name: "news: \"MINING.COM\" mining", path: "news", body: { keyword: "\"MINING.COM\" mining" } },
  { name: "organic: site:mining.com, past day", path: "organic", body: { keyword: "site:mining.com", search_param: "&tbs=qdr:d" } },
];

const now = Date.now();
let total = 0;
for (const t of tries) {
  const body = [{ location_name: "United States", language_name: "English", depth: 50, ...t.body }];
  const res = await fetch(`https://api.dataforseo.com/v3/serp/google/${t.path}/live/advanced`, {
    method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const json = await res.json();
  total += json.cost || 0;
  let mining = [];
  try { mining = parseDataForSeoNews(json, { domain: "mining.com", now }); } catch (e) { mining = []; console.log(`  parse error: ${e.message}`); }
  const fresh = mining.filter((m) => m.published && now - Date.parse(m.published) < 30 * 3600e3);
  const undated = mining.filter((m) => !m.published).length;
  console.log(`\n## ${t.name}  (HTTP ${res.status}, cost $${json.cost ?? "?"})`);
  console.log(`  ${describeDataForSeo(json)}`);
  console.log(`  mining.com links: ${mining.length}, from the last 30h: ${fresh.length}, without a date: ${undated}`);
  for (const m of mining.slice(0, 6)) console.log(`   - ${m.published || "no date"}  ${m.title}`);
  const firstItem = json.tasks?.[0]?.result?.[0]?.items?.[0];
  if (firstItem) console.log(`  sample item fields: ${Object.keys(firstItem).join(", ")}`);
}
console.log(`\nTotal DataForSEO cost of this probe: $${total.toFixed(4)}`);
