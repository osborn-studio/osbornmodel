import { z } from "zod";
import fixture from "./fixture.json";
import { buildCompanyOnePager } from "./upstream";
export const SKILL_ID = "research.company-onepager";
export const MODEL_ID = "finance-company-onepager";
export const VERSION = "1.0.0";
export const MAX_BYTES = 32768;
const text = (max: number) => z.string().trim().min(1).max(max);
const date = text(10).regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => { const d = new Date(s); return Number.isFinite(+d) && d.toISOString().slice(0, 10) === s; });
const ids = z.array(text(64)).min(1).max(5);
const note = z.object({ text: text(220), source_document_ids: ids }).strict();
const reference = z.object({ runId: z.string().uuid(), path: z.string().regex(/^\/outputs\/[A-Za-z0-9_.-]{1,80}$/), outputHash: z.string().regex(/^sha256:[a-f0-9]{64}$/) }).strict();
const observation = z.object({ value: z.union([z.number().finite(), text(80)]), unit: text(32), period: text(40), basis: text(80), as_of: date, source_document_ids: ids, reference: reference.optional() }).strict();
const metric = z.object({ label: text(48), observation }).strict();
export const InputSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  company: z.object({ name: text(80), ticker: text(24) }).strict(), as_of: date, audience: text(80),
  summary: note, key_metrics: z.array(metric).min(1).max(4), valuation: z.array(metric).max(2).default([]),
  catalysts: z.array(note).min(1).max(3), risks: z.array(note).min(1).max(3),
  open_questions: z.array(text(160)).min(1).max(2), data_gaps: z.array(text(160)).min(1).max(3),
  sources: z.array(z.object({ id: text(64), title: text(100), locator: text(160) }).strict()).min(1).max(8),
}).strict().superRefine((input, ctx) => {
  // Bound total prose as well as individual rows; locators are rendered in addition.
  const contentLength = JSON.stringify(input).replace(/"[^"]+":/g, "").length;
  if (contentLength > 6000) ctx.addIssue({ code: "custom", message: "Single-page content budget exceeded" });
  // Conservative line accounting treats every glyph as full-width and preserves newlines.
  // This bounds the desktop/A4 layout without browser, font downloads or clipping facts.
  const lines = (value: string, width: number) => value.split(/\r?\n/).reduce((n, line) => n + Math.max(1, Math.ceil([...line].length / width)), 0);
  const small = (value: string) => lines(value, 37) * 12;
  const prose = (value: string) => lines(value, 28) * 16;
  const metricHeight = (rows: typeof input.key_metrics, path: string) => 30 + rows.reduce((n, m, i) => {
    const o = m.observation;
    return n + 5 + prose(m.label + ": " + o.value + " " + o.unit + " · " + o.period + " · " + o.basis + " · as-of " + o.as_of)
      + small("input " + path + "/" + i + "/observation · " + o.source_document_ids.join(", "))
      + (o.reference ? small("authorized run " + o.reference.runId + o.reference.path + " · " + o.reference.outputHash) : 0);
  }, 0);
  const noteHeight = (rows: typeof input.catalysts, path: string) => 30 + rows.reduce((n, r, i) => n + 5 + prose(r.text) + small("input " + path + "/" + i + " · " + r.source_document_ids.join(", ")), 0);
  const listHeight = (rows: string[], path: string) => 30 + rows.reduce((n, r, i) => n + 5 + prose(r) + small("input " + path + "/" + i), 0);
  const gridHeight = Math.max(metricHeight(input.key_metrics, "/key_metrics"), metricHeight(input.valuation, "/valuation"))
    + Math.max(noteHeight(input.catalysts, "/catalysts"), noteHeight(input.risks, "/risks"))
    + Math.max(listHeight(input.open_questions, "/open_questions"), listHeight(input.data_gaps, "/data_gaps"));
  const footerHeight = 60 + input.sources.reduce((n, r) => n + 18 + lines(r.id + " · " + r.title + " · " + r.locator, 68) * 14, 0);
  const headerHeight = 130 + lines(input.company.name + input.company.ticker, 30) * 30 + lines(input.summary.text, 58) * 16;
  if (gridHeight + footerHeight + headerHeight > 1000) ctx.addIssue({ code: "custom", message: "Condense content to fit one page" });
  const registered = new Set(input.sources.map(s => s.id));
  if (registered.size !== input.sources.length) ctx.addIssue({ code: "custom", message: "Duplicate sources" });
  const observations = [...input.key_metrics, ...input.valuation].map(m => m.observation);
  for (const item of [input.summary, ...input.catalysts, ...input.risks, ...observations])
    if (item.source_document_ids.some(id => !registered.has(id))) ctx.addIssue({ code: "custom", message: "Unknown source" });
  for (const o of observations) if (o.as_of > input.as_of) ctx.addIssue({ code: "custom", message: "Observation after document as-of" });
  try { buildCompanyOnePager(input); } catch { ctx.addIssue({ code: "custom", message: "Invalid one-page content" }); }
});
export type OnePagerInput = z.infer<typeof InputSchema>;
export const sampleInput: OnePagerInput = InputSchema.parse({ ...fixture, currency: "CNY", sources: ["company-profile", "financial-fixture", "dcf-fixture", "event-fixture", "risk-fixture"].map(id => ({ id, title: "Synthetic " + id, locator: "Bundled company-onepager fixture: " + id })) });
export const escapeHTML = (value: unknown) => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** Every supplied row, including prose containing numbers, retains its input pointer. */
export function calculate(raw: OnePagerInput) {
  const input = InputSchema.parse(raw);
  const document = buildCompanyOnePager(input);
  const e = escapeHTML;
  const locator = (path: string, sources: string[] = []) => `<small>input ${e(path)}${sources.length ? " · " + sources.map(e).join(", ") : ""}</small>`;
  const prose = (title: string, rows: string[], path: string) => `<section><h2>${title}</h2>${rows.map((s, i) => `<p>${e(s)}${locator(path + "/" + i)}</p>`).join("")}</section>`;
  const notes = (title: string, rows: z.infer<typeof note>[], path: string) => `<section><h2>${title}</h2>${rows.map((s, i) => `<p>${e(s.text)}${locator(path + "/" + i, s.source_document_ids)}</p>`).join("")}</section>`;
  const metrics = (title: string, rows: z.infer<typeof metric>[], path: string) => `<section><h2>${title}</h2>${rows.length ? rows.map((m, i) => {
    const o = m.observation;
    return `<p><b>${e(m.label)}: ${e(o.value)} ${e(o.unit)}</b> · ${e(o.period)} · ${e(o.basis)} · as-of ${e(o.as_of)}${locator(path + "/" + i + "/observation", o.source_document_ids)}${o.reference ? `<small>authorized run ${e(o.reference.runId)}${e(o.reference.path)} · ${e(o.reference.outputHash)}</small>` : ""}</p>`;
  }).join("") : "<p>Unavailable — no valuation supplied.</p>"}</section>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${e(input.company.name)} · draft</title><style>
*{box-sizing:border-box}body{margin:0;background:#eee;color:#18252b;font:12px/1.3 system-ui}article{background:white;max-width:210mm;margin:auto;padding:9mm;min-height:270mm}h1{font-size:23px;margin:0}h2{font-size:13px;border-bottom:1px solid #ccd6d8;margin:10px 0 5px}p{margin:5px 0;overflow-wrap:anywhere}small{display:block;font-size:9px;color:#52646d;overflow-wrap:anywhere}.grid{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}footer{font-size:10px} @page{size:A4;margin:0}@media print{body{background:white}article{margin:0}}
</style></head><body><article><header><h1>${e(input.company.name)} · ${e(input.company.ticker)}</h1>${locator("/company")}<p>As-of ${e(input.as_of)} · ${e(input.audience)} · Currency: ${e(input.currency)} · Document status: draft</p>${locator("/as_of, /audience, /currency")}</header><section><h2>Summary</h2><p>${e(input.summary.text)}${locator("/summary", input.summary.source_document_ids)}</p></section><div class="grid">${metrics("Key metrics", input.key_metrics, "/key_metrics")}${metrics("Valuation", input.valuation, "/valuation")}${notes("Catalysts", input.catalysts, "/catalysts")}${notes("Risks", input.risks, "/risks")}${prose("Open questions", input.open_questions, "/open_questions")}${prose("Data gaps", input.data_gaps, "/data_gaps")}</div><footer><h2>Source footnotes</h2>${input.sources.map((s, i) => `<p><b>${e(s.id)}</b> · ${e(s.title)} · ${e(s.locator)}${locator("/sources/" + i)}</p>`).join("")}<p>Deterministic research draft · Trade action: none · User facts are not independently verified.</p></footer></article></body></html>`;
  return { status: "succeeded" as const, document, html, gaps: input.data_gaps };
}
export type OnePagerOutput = ReturnType<typeof calculate>;
