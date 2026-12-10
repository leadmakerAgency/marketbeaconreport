// Tiny runner for the generated n8n workflow's Code nodes (used by test-workflow.mjs and test-run.mjs).
import fs from "node:fs";
import assert from "node:assert/strict";

const wf = JSON.parse(fs.readFileSync(new URL("./n8n-mining-news.json", import.meta.url), "utf8"));
const node = (name) => wf.nodes.find((n) => n.name === name) ?? assert.fail(`no node ${name}`);
const AsyncFunction = (async () => {}).constructor;
export const out = {}; // node name -> items [{ json, binary, pid }]
export const staticData = { global: {} };
const execution = { id: "999" };

function ref(name) {
  const items = out[name] ?? (() => { throw new Error(`node "${name}" has not run`); })();
  return { first: () => items[0], last: () => items.at(-1), all: () => items, _items: items };
}

export async function runCode(name, input) {
  const n = node(name);
  const each = n.parameters.mode === "runOnceForEachItem";
  const fn = new AsyncFunction("$", "$input", "$json", "$execution", "$getWorkflowStaticData", "$itemIndex", n.parameters.jsCode);
  const results = [];
  if (each) {
    for (const [idx, it] of input.entries()) {
      const $ = (nm) => { const r = ref(nm); return { ...r, item: r._items.find((x) => x.pid === it.pid) ?? r._items[0] }; };
      const res = await fn($, { item: it, first: () => it, all: () => [it] }, it.json, execution, () => staticData.global, idx);
      if (res) results.push({ json: res.json, binary: res.binary, pid: it.pid });
    }
  } else {
    const $ = (nm) => ref(nm);
    const res = (await fn($, { first: () => input[0], all: () => input }, undefined, execution, () => staticData.global, 0)) || [];
    res.forEach((r, i) => results.push({ json: r.json, binary: r.binary, pid: input.length === 1 && res.length > 1 ? i : (input[i]?.pid ?? i) }));
  }
  out[name] = results;
  return results;
}
export const set = (name, items) => (out[name] = items, items);
export const httpEach = (name, input, respond) => set(name, input.map((it) => ({ json: respond(it), pid: it.pid })));


/** Test helper: shapes feed items like a DataForSEO Google News (live, advanced) response, snippet-length text only. */
export function toDataForSeo(items) {
  const ts = (iso) => iso.replace("T", " ").replace(/\.\d{3}Z$/, " +00:00");
  return {
    status_code: 20000, status_message: "Ok.",
    tasks: [{ status_code: 20000, status_message: "Ok.", result: [{ items: items.map((it, i) => ({
      type: "news_search", rank_absolute: i + 1, domain: "www.mining.com", title: it.title, url: it.url,
      snippet: it.text.split(/\s+/).slice(0, 30).join(" ") + " ...", timestamp: ts(it.published),
    })) }] }],
  };
}

export const nodeParams = (name) => node(name).parameters;
