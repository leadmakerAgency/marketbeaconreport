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
  const fn = new AsyncFunction("$", "$input", "$json", "$execution", "$getWorkflowStaticData", n.parameters.jsCode);
  const results = [];
  if (each) {
    for (const it of input) {
      const $ = (nm) => { const r = ref(nm); return { ...r, item: r._items.find((x) => x.pid === it.pid) ?? r._items[0] }; };
      const res = await fn($, { item: it, first: () => it, all: () => [it] }, it.json, execution, () => staticData.global);
      if (res) results.push({ json: res.json, binary: res.binary, pid: it.pid });
    }
  } else {
    const $ = (nm) => ref(nm);
    const res = (await fn($, { first: () => input[0], all: () => input }, undefined, execution, () => staticData.global)) || [];
    res.forEach((r, i) => results.push({ json: r.json, binary: r.binary, pid: input.length === 1 && res.length > 1 ? i : (input[i]?.pid ?? i) }));
  }
  out[name] = results;
  return results;
}
export const set = (name, items) => (out[name] = items, items);
export const httpEach = (name, input, respond) => set(name, input.map((it) => ({ json: respond(it), pid: it.pid })));

