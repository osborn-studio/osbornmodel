import "server-only";
import type { SavedCalculation } from "./runtime";
const escape = (value: unknown) => String(value ?? "Missing / not eligible").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
/** Only an already owner-verified retained artifact is accepted; no DOM scraping. */
export function exportCalculation(saved: SavedCalculation, format: "json" | "html"): string {
  if (format === "json") return JSON.stringify(saved, null, 2);
  const { output, meta } = saved;
  const tables = output.tables.map(table => {
    const columns = [...new Set(table.rows.flatMap(row => Object.keys(row)))];
    return `<h2>${escape(table.id)}</h2><table><thead><tr>${columns.map(key => `<th>${escape(key)}</th>`).join("")}</tr></thead><tbody>${table.rows.map(row => `<tr>${columns.map(key => `<td>${escape(row[key])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(output.skillId)} — saved calculation</title><style>body{font:16px system-ui;max-width:1100px;margin:2rem auto;padding:1rem;color:#172532}table{border-collapse:collapse;display:block;overflow:auto;width:100%;margin:1rem 0}td,th{border:1px solid #b6c4ca;padding:.4rem;text-align:left;white-space:nowrap}pre{white-space:pre-wrap;overflow-wrap:anywhere}li{margin:.5rem 0}</style><h1>${escape(output.skillId)}</h1><p>Run ${escape(saved.runId)} · version ${escape(meta.version)} · ${escape(meta.mode)} · ${escape(meta.verificationStatus)}</p><p>Derived from sample: ${escape(meta.derivedFromSampleId)} · Saved ${escape(saved.createdAt)}</p><h2>Summary</h2><pre>${escape(JSON.stringify(output.summary, null, 2))}</pre><h2>Limits and provenance</h2><ul>${output.warnings.map(w => `<li>${escape(w)}</li>`).join("")}</ul><pre>${escape(JSON.stringify(output.provenance, null, 2))}</pre>${tables}<h2>Checks</h2><pre>${escape(JSON.stringify(output.checks, null, 2))}</pre><h2>Retained input and version evidence</h2><pre>${escape(JSON.stringify({ input: saved.input, meta, replayResult: saved.replayResult }, null, 2))}</pre></html>`;
}
