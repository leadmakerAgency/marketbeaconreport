// Runs a generated n8n workflow file on this computer: the Code nodes run as they are, web requests are answered by
// `http(node, request)`, and everything else (GitHub, Sheets, Gmail, Claude, OpenAI) by `fake(node, item, index)`.
import fs from "node:fs";

const AsyncFunction = (async () => {}).constructor;

export async function runWorkflow(file, { now = Date.now(), config = {}, http, fake, memory = {}, log = () => {} }) {
  const wf = JSON.parse(fs.readFileSync(new URL(file, import.meta.url), "utf8"));
  const byName = Object.fromEntries(wf.nodes.map((n) => [n.name, n]));
  const out = {};
  const start = Date.now();
  class SimDate extends Date { constructor(...a) { a.length ? super(...a) : super(SimDate.now()); } static now() { return now + (Date.now() - start); } }
  const ref = (name) => {
    if (!byName[name]) throw new Error(`no node "${name}"`);
    const items = out[name];
    if (!items) throw new Error(`node "${name}" has not run`);
    return { first: () => items[0], last: () => items.at(-1), all: () => items };
  };
  // {{ }} expressions, as far as these workflows use them
  const evaluate = (v, $json) => {
    if (typeof v !== "string" || v[0] !== "=") return v;
    const run = (js) => new Function("$json", "$", `return (${js})`)($json, ref);
    const whole = /^=\{\{([\s\S]*)\}\}$/.exec(v);
    return whole && !whole[1].includes("}}") ? run(whole[1]) : v.slice(1).replace(/\{\{([\s\S]*?)\}\}/g, (m, js) => run(js));
  };

  async function runNode(n, input) {
    const p = n.parameters;
    if (n.type.endsWith(".code")) {
      let js = p.jsCode;
      if (n.name === "Config") js = js.replace("const settings = {", "let settings = {").replace("if (!/.+@.+/", `settings = { ...settings, ...${JSON.stringify(config)} };\nif (!/.+@.+/`);
      const fn = new AsyncFunction("$", "$input", "$json", "$execution", "$getWorkflowStaticData", "$itemIndex", "Date", js);
      if (p.mode === "runOnceForEachItem") {
        const res = [];
        for (const [i, it] of input.entries()) {
          const $ = (name) => ({ ...ref(name), item: out[name][it.trail?.[name] ?? i] });
          const r = await fn($, { item: it, first: () => it, all: () => [it] }, it.json, { id: "999" }, () => memory, i, SimDate);
          if (r) res.push({ json: r.json, from: i });
        }
        return res;
      }
      const r = await fn(ref, { first: () => input[0], all: () => input }, undefined, { id: "999" }, () => memory, 0, SimDate);
      return (r || []).map((x, i) => ({ json: x.json, from: x.pairedItem?.item ?? (input.length === 1 ? 0 : i) }));
    }
    const isWeb = n.type.endsWith(".httpRequest") && (p.method ?? "GET") === "GET";
    const res = [];
    for (const [i, it] of input.entries()) {
      if (!isWeb) { res.push(...[].concat(await fake(n.name, it.json, i, { evaluate: (v) => evaluate(v, it.json), parameters: p })).map((json) => ({ json, from: i }))); continue; }
      const headers = Object.fromEntries((p.headerParameters?.parameters || []).map((h) => [h.name, evaluate(h.value, it.json)]));
      try {
        const text = await http(n.name, { url: evaluate(p.url, it.json), headers });
        res.push({ json: p.options?.response?.response?.responseFormat === "text" ? { data: text } : JSON.parse(text), from: i });
      } catch (e) {
        if (n.onError !== "continueRegularOutput") throw e;
        res.push({ json: { error: { message: String(e.message || e) } }, from: i });
      }
    }
    return res;
  }

  async function step(name, input) {
    const n = byName[name];
    if (!input.length) return;
    const next = wf.connections[name]?.main || [];
    if (n.type.endsWith(".if")) {
      const c = n.parameters.conditions.conditions[0];
      const sides = [[], []];
      for (const it of input) sides[String(evaluate(c.leftValue, it.json)) === String(c.rightValue) ? 0 : 1].push(it);
      log(`${name}: ${sides[0].length} yes, ${sides[1].length} no`);
      out[name] = sides[0];
      for (const k of [1, 0]) for (const l of next[k] || []) await step(l.node, sides[k]); // side branches first, as in n8n
      return;
    }
    const items = await runNode(n, input);
    // Remember which item of every earlier node this one came from.
    items.forEach((it, i) => { const parent = input[it.from]; it.trail = { ...(parent?.trail || {}), [name]: i }; });
    out[name] = items;
    log(`${name}: ${items.length} item(s)`);
    for (const l of next[0] || []) await step(l.node, items);
  }
  await step("Run manually", [{ json: {} }]).catch((e) => { e.out = out; throw e; });
  return { out, memory };
}
