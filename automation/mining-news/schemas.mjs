// JSON schemas for Claude's structured outputs (output_config.format). Every object needs
// additionalProperties: false and every property listed in required.

const str = { type: "string" };
const strList = { type: "array", items: str };

export const SCHEMAS = {
  select: {
    type: "object",
    additionalProperties: false,
    required: ["picks", "skipped"],
    properties: {
      picks: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["url", "angle", "companies", "tickers"],
          properties: { url: str, angle: str, companies: strList, tickers: strList },
        },
      },
      skipped: {
        type: "array",
        items: { type: "object", additionalProperties: false, required: ["url", "reason"], properties: { url: str, reason: str } },
      },
    },
  },
  write: {
    type: "object",
    additionalProperties: false,
    required: ["title", "preview", "body_markdown", "keywords", "tickers", "sources", "image_brief"],
    properties: {
      title: str,
      preview: str,
      body_markdown: str,
      keywords: strList,
      tickers: strList,
      sources: {
        type: "array",
        items: { type: "object", additionalProperties: false, required: ["label", "url"], properties: { label: str, url: str } },
      },
      image_brief: str,
    },
  },
  factcheck: {
    type: "object",
    additionalProperties: false,
    required: ["result", "problems", "corrected_body_markdown"],
    properties: {
      result: { type: "string", enum: ["pass", "fixed", "fail"] },
      problems: {
        type: "array",
        items: { type: "object", additionalProperties: false, required: ["claim", "issue", "fix"], properties: { claim: str, issue: str, fix: str } },
      },
      corrected_body_markdown: str,
    },
  },
};
