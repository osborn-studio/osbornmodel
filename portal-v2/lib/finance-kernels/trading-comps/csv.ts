import { MAX_BYTES, numericFields, PeerSchema, type Peer, type CompsInput, type CompsOutput } from "./index";
export const CSV_COLUMNS = ["ticker", "name", "comparable", "comparability_reason", "as_of", "currency", "unit", "ltm_period", "ntm_period", ...numericFields, "source_document_ids"];
/** RFC 4180 quoted cells, doubled quotes and CRLF. No coercion of blank numeric facts to zero. */
export function parseCSV(csv: string): Peer[] {
  if (new TextEncoder().encode(csv).length > MAX_BYTES) throw new Error("CSV exceeds 128 KiB");
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false; let closed = false;
  const push = () => { row.push(cell); cell = ""; closed = false; };
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) { if (c === '"') { if (csv[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; closed = true; } } else cell += c; }
    else if (c === ',' || c === '\n' || c === '\r') {
      push(); if (c !== ',') { if (c === '\r' && csv[i + 1] === '\n') i++; rows.push(row); row = []; if (rows.length > 101) throw new Error("CSV exceeds 100 peers"); }
    } else if (c === '"' && !cell && !closed) quoted = true;
    else { if (closed || c === '"') throw new Error("Malformed CSV quote"); cell += c; }
  }
  if (quoted) throw new Error("Unclosed CSV quote");
  if (cell || row.length || closed) { push(); rows.push(row); }
  const headers = rows.shift()?.map(s => s.replace(/^\uFEFF/, ""));
  if (!headers || headers.length !== CSV_COLUMNS.length || new Set(headers).size !== headers.length || CSV_COLUMNS.some(c => !headers.includes(c))) throw new Error("CSV requires the exact template columns");
  if (rows.length > 100) throw new Error("CSV exceeds 100 peers");
  return rows.map((cells, i) => {
    if (cells.length !== headers.length) throw new Error(`CSV row ${i + 2}: incorrect column count`);
    const value: Record<string, unknown> = Object.fromEntries(headers.map((h, j) => [h, cells[j].trim()]));
    for (const f of numericFields) { const s = value[f] as string; if (s && !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) throw new Error(`CSV row ${i + 2}: invalid ${f}`); value[f] = s ? Number(s) : null; }
    if (value.comparable !== "true" && value.comparable !== "false") throw new Error(`CSV row ${i + 2}: comparable must be true/false`);
    value.comparable = value.comparable === "true";
    value.source_document_ids = (value.source_document_ids as string).split("|").filter(Boolean);
    return PeerSchema.parse(value);
  });
}
// Spreadsheet formula injection protection, including whitespace/control prefixes.
export function csvCell(value: unknown): string {
  let s = value == null ? "" : String(value);
  if (typeof value === "string" && /^[\s]*[=+\-@]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function inputCSV(input: CompsInput): string {
  return [CSV_COLUMNS.join(","), ...input.peers.map(p => CSV_COLUMNS.map(c => csvCell(c === "source_document_ids" ? p.source_document_ids.join("|") : p[c as keyof Peer])).join(","))].join("\r\n");
}
export function outputCSV(runId: string, input: CompsInput, output: CompsOutput): string {
  const rows: unknown[][] = [["runId", "section", "ticker/metric", "field", "value"], [runId, "methodology", "", "rules", output.methodology.rules]];
  for (const [k, v] of Object.entries(input)) if (k !== "peers") rows.push([runId, "methodology", "", k, typeof v === "object" ? JSON.stringify(v) : v]);
  for (const p of input.peers) for (const [k, v] of Object.entries(p)) rows.push([runId, "input", p.ticker, k, Array.isArray(v) ? v.join("|") : v]);
  for (const p of output.peers) for (const [k, v] of Object.entries({ equity_value: p.equity_value, net_debt: p.net_debt, enterprise_value: p.enterprise_value, ...p.multiples })) rows.push([runId, "result", p.ticker, k, v]);
  for (const p of output.excluded) rows.push([runId, "excluded", p.ticker, "reasons", p.reasons.join("; ")]);
  for (const [metric, stats] of Object.entries(output.statistics)) for (const [k, v] of Object.entries(stats)) rows.push([runId, "statistics", metric, k, v]);
  return rows.map(row => row.map(csvCell).join(",")).join("\r\n");
}
