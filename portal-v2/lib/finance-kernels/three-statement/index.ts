import { z } from "zod";
import fixture from "./fixture.json";
import { buildThreeStatementForecast, type ThreeStatementForecastPeriod } from "./upstream";
export const SKILL_ID = "finance.three-statement-forecast";
export const MODEL_ID = "finance-three-statement";
export const VERSION = "1.0.0";
export const MAX_BYTES = 32768;
export const MONEY_BOUND = 1e9;
const text = (max: number) => z.string().trim().min(1).max(max);
const money = z.number().finite().min(-MONEY_BOUND).max(MONEY_BOUND);
const positive = money.nonnegative();
const ratio = z.number().finite().min(0).max(1);
const days = z.number().finite().min(0).max(3650);
const ids = z.array(text(64)).min(1).max(8).refine(v => new Set(v).size === v.length, "Duplicate source IDs");
const date = z.string().date();
export const ActualSchema = z.object({
 period: z.string().regex(/^FY\d{4}A$/), revenue: positive, cogs: positive, opex: positive,
 depreciation: positive, taxes: positive, cash: money, accounts_receivable: positive,
 inventory: positive, net_ppe: positive, accounts_payable: positive, debt: positive,
 share_capital: positive, retained_earnings: money, source_document_ids: ids,
}).strict();
export const DriverSchema = z.object({
 period: z.string().regex(/^FY\d{4}E$/), revenue_growth: z.number().finite().gt(-1).max(10),
 gross_margin: ratio, opex_percent_revenue: ratio, tax_rate: ratio, dso: days, inventory_days: days,
 dpo: days, capex_percent_revenue: ratio, depreciation_percent_opening_ppe: ratio,
 dividend_payout: ratio, debt_change: money, source_document_ids: ids,
}).strict();
/** USDm / USDbn explicitly encode currency and scale; no missing unit is guessed. */
export const InputSchema = z.object({
 fixture_scope: text(300).optional(), company: z.object({ name: text(160), ticker: text(30) }).strict(),
 currency: z.string().regex(/^[A-Z]{3}(m|bn)?$/), scenario: z.enum(["base", "bear", "bull"]),
 actual: ActualSchema, forecasts: z.array(DriverSchema).min(1).max(10),
 sources: z.array(z.object({ id: text(64), title: text(160), url: text(256), as_of: date, notes: text(300) }).strict()).min(1).max(16),
}).strict().superRefine((input, ctx) => {
 const fail = (message: string) => ctx.addIssue({ code: "custom", message });
 const known = new Set(input.sources.map(s => s.id));
 if (known.size !== input.sources.length) fail("Duplicate sources");
 for (const row of [input.actual, ...input.forecasts]) if (row.source_document_ids.some(id => !known.has(id))) fail("Unknown source ID");
 let year = Number(input.actual.period.slice(2,6));
 for (const driver of input.forecasts) { const next = Number(driver.period.slice(2,6)); if (next <= year) fail("Forecast periods must be unique and chronological after actual"); year = next; }
 try { const forecast = buildThreeStatementForecast(input); assertBounded(forecast); }
 catch (error) { fail(error instanceof Error ? error.message : "Invalid forecast"); }
});
function assertBounded(value: unknown): void {
 if (typeof value === "number" && (!Number.isFinite(value) || Math.abs(value) > MONEY_BOUND)) throw new Error("Forecast monetary value exceeds finite bound");
 if (value && typeof value === "object") for (const v of Object.values(value)) assertBounded(v);
}
export type ForecastInput = z.infer<typeof InputSchema>;
export const sampleInput: ForecastInput = InputSchema.parse(fixture);
export const escapeHTML = (value: unknown) => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** Independent check uses statement line items, never the reported totals or a plug. */
export function auditPeriod(opening: { cash: number; retained_earnings: number }, p: ThreeStatementForecastPeriod) {
 const b = p.balance_sheet, c = p.cash_flow_statement, i = p.income_statement;
 const assets = b.cash + b.accounts_receivable + b.inventory + b.net_ppe;
 const liabilitiesAndEquity = b.accounts_payable + b.debt + b.share_capital + b.retained_earnings;
 const operating = i.net_income + i.depreciation - c.change_in_accounts_receivable - c.change_in_inventory + c.change_in_accounts_payable;
 const investing = -c.capex, financing = c.debt_change - c.dividends;
 const expectedCash = opening.cash + operating + investing + financing;
 const expectedRetainedEarnings = opening.retained_earnings + i.net_income - c.dividends;
 const balanceDifference = assets - liabilitiesAndEquity;
 const cashDifference = b.cash - expectedCash, retainedEarningsDifference = b.retained_earnings - expectedRetainedEarnings;
 const ok = [balanceDifference, cashDifference, retainedEarningsDifference, c.net_income-i.net_income, c.depreciation-i.depreciation, b.total_assets-assets, b.total_liabilities_and_equity-liabilitiesAndEquity, c.operating_cash_flow-operating, c.investing_cash_flow-investing, c.financing_cash_flow-financing, c.net_change_in_cash-operating-investing-financing].every(v => Number.isFinite(v) && Math.abs(v) <= 1e-9);
 return { period: p.period, openingCash: opening.cash, operating, investing, financing, expectedCash, closingCash: b.cash, cashDifference,
 openingRetainedEarnings: opening.retained_earnings, netIncome: i.net_income, dividends: c.dividends, expectedRetainedEarnings, closingRetainedEarnings: b.retained_earnings, retainedEarningsDifference,
 assets, liabilitiesAndEquity, balanceDifference, status: ok ? "OK" as const : "ERROR" as const };
}
export function calculate(raw: ForecastInput) {
 const input = InputSchema.parse(raw), forecast = buildThreeStatementForecast(input);
 let opening = input.actual;
 const bridges = forecast.periods.map(p => { const audit = auditPeriod(opening, p); opening = { ...opening, ...p.balance_sheet }; return audit; });
 const status = forecast.model_status === "OK" && bridges.every(b => b.status === "OK") ? "succeeded" as const : "blocked" as const;
 const e = escapeHTML;
 const table = (name: string, value: object) => `<h3>${e(name)}</h3><table>${Object.entries(value).map(([k,v]) => `<tr><th>${e(k)}</th><td>${e(v)}</td></tr>`).join("")}</table>`;
 const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Three-statement forecast</title><style>body{font:14px system-ui;margin:24px;color:#18252b}table{border-collapse:collapse;width:100%;max-width:800px}th,td{padding:6px;border-bottom:1px solid #ddd;text-align:left;overflow-wrap:anywhere}h2{margin-top:32px}p{overflow-wrap:anywhere}</style></head><body><h1>${e(input.company.name)} · ${e(input.company.ticker)}</h1><p>Currency/scale ${e(input.currency)} · Scenario ${e(input.scenario)} · ${e(forecast.model_status)} · Independent ${status === "succeeded" ? "OK" : "ERROR"}</p><p>Caller-supplied assumptions; no live data. No balance-sheet plug. Trade action: none. Negative cash denotes a funding shortfall, not new financing. Debt has no interest driver in this pinned model.</p>${table("Opening actual " + input.actual.period,input.actual)}${forecast.periods.map((p,i) => `<h2>${e(p.period)} · ${e(p.checks.status)}</h2><p>Source IDs: ${p.source_document_ids.map(e).join(", ")}</p>${table("Income statement",p.income_statement)}${table("Balance sheet",p.balance_sheet)}${table("Cash flow",p.cash_flow_statement)}${table("Cash bridge / retained-earnings roll-forward / independent balance difference",bridges[i])}${table("Kernel checks",p.checks)}`).join("")}<h2>Sources</h2>${input.sources.map(s => `<p>${e(s.id)} · ${e(s.title)} · ${e(s.as_of)} · ${e(s.url)} · ${e(s.notes)}</p>`).join("")}</body></html>`;
 return { status, forecast, bridges, html, gaps: status === "blocked" ? ["ERROR: independent statement checks failed"] : [] };
}
export type ForecastOutput = ReturnType<typeof calculate>;
export function dataContext(input: ForecastInput) {
 return { asOf: input.sources.map(s => s.as_of).sort().at(-1)!, currency: input.currency.slice(0,3), unit: input.currency.endsWith("bn") ? "billions" : input.currency.endsWith("m") ? "millions" : "ones" };
}
