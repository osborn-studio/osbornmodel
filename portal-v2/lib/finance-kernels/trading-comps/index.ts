import { z } from "zod";
import fixture from "./fixture.json";
import { buildTradingComps, type TradingPeerInput } from "./upstream";

export const SKILL_ID = "equity.trading-comps";
export const MODEL_ID = "finance-trading-comps";
export const VERSION = "1.0.0";
export const MAX_BYTES = 131072;
export const numericFields = ["share_price", "diluted_shares", "debt", "cash", "minority_interest", "preferred_stock", "revenue_ltm", "ebitda_ltm", "revenue_ntm", "ebitda_ntm"] as const;
const number = z.number().finite().min(-1e12).max(1e12).nullable();
const text = z.string().trim().max(120);
export const PeerSchema = z.object({
  ticker: text.min(1).max(30), name: text.min(1), comparable: z.boolean(), comparability_reason: z.string().trim().min(1).max(300),
  as_of: z.union([z.string().date(), z.literal("")]), currency: z.union([z.string().regex(/^[A-Z]{3}$/), z.literal("")]),
  unit: z.enum(["million", "thousand", "ones", ""]), ltm_period: text.max(40), ntm_period: text.max(40),
  share_price: number, diluted_shares: number, debt: number, cash: number, minority_interest: number, preferred_stock: number,
  revenue_ltm: number, ebitda_ltm: number, revenue_ntm: number, ebitda_ntm: number,
  source_document_ids: z.array(text.min(1)).max(10),
}).strict();
export const MethodologySchema = z.object({
  as_of: z.string().date(), currency: z.string().regex(/^[A-Z]{3}$/), unit: z.enum(["million", "thousand", "ones"]),
  period_basis: z.object({ ltm: text.min(1).max(40), ntm: text.min(1).max(40) }).strict(),
  decimals: z.number().int().min(0).max(8),
}).strict();
export const InputSchema = MethodologySchema.extend({ peers: z.array(PeerSchema).max(100) }).strict().superRefine((v, ctx) => {
  if (new Set(v.peers.map(p => p.ticker)).size !== v.peers.length) ctx.addIssue({ code: "custom", message: "Duplicate ticker" });
  if (v.period_basis.ltm === v.period_basis.ntm) ctx.addIssue({ code: "custom", message: "LTM and NTM must identify distinct periods" });
});
export type CompsInput = z.infer<typeof InputSchema>;
export type Peer = z.infer<typeof PeerSchema>;
export const sampleInput: CompsInput = {
  as_of: fixture.as_of, currency: "USD", unit: "million", period_basis: fixture.period_basis, decimals: 4,
  peers: fixture.peers.map(p => ({ ...p, currency: "USD", unit: "million" })),
};
export const RULES = "EV = price × diluted shares + debt − cash + minority interest + preferred stock. Financial amounts and shares use the stated scale; price is currency/share. Entire peer excluded if either EBITDA/revenue or diluted shares is missing or below 0.000001 (including zero and negatives), or bridge/basis/source is incomplete. No FX conversion. LTM/NTM never pooled. Quartiles interpolate sorted unrounded ratios at (n−1)p; median p=0.5; singleton quartiles equal its value. Round output only using Number.toFixed(decimals) (JS binary floating point).";
export function calculate(raw: unknown) {
  const input = InputSchema.parse(raw);
  const excluded: { ticker: string; reasons: string[] }[] = [];
  const accepted: TradingPeerInput[] = [];
  for (const p of input.peers) {
    const reasons: string[] = [];
    if (!p.comparable) reasons.push(`USER_EXCLUDED: ${p.comparability_reason}`);
    for (const field of ["as_of", "currency", "unit"] as const) if (!p[field] || p[field] !== input[field]) reasons.push(`${field}: missing or incompatible (${p[field] || "missing"})`);
    for (const [field, basis] of [["ltm_period", "ltm"], ["ntm_period", "ntm"]] as const) if (!p[field] || p[field] !== input.period_basis[basis]) reasons.push(`${field}: missing or incompatible (${p[field] || "missing"})`);
    if (!p.source_document_ids.length) reasons.push("MISSING_SOURCE");
    for (const f of numericFields) if (p[f] === null) reasons.push(`${f}: missing${f === "debt" || f === "cash" ? " net debt bridge" : ""}`);
    for (const f of ["ebitda_ltm", "ebitda_ntm", "revenue_ltm", "revenue_ntm", "diluted_shares"] as const) if (p[f] !== null && p[f]! < 1e-6) reasons.push(`${f}: nonpositive or below 0.000001; excluded`);
    for (const f of ["share_price", "debt", "cash", "minority_interest", "preferred_stock"] as const) if (p[f] !== null && p[f]! < 0) reasons.push(`${f}: negative; excluded`);
    if (reasons.length) excluded.push({ ticker: p.ticker, reasons });
    else accepted.push(p as TradingPeerInput);
  }
  const result = accepted.length ? buildTradingComps({ ...input, peers: accepted }) : null;
  const round = (n: number) => Number(n.toFixed(input.decimals));
  const { peers: _peers, ...methodology } = input;
  void _peers;
  return {
    status: result ? "succeeded" as const : "blocked" as const,
    methodology: { ...methodology, rules: RULES },
    peers: result?.included_peers.map(p => ({ ...p, net_debt: round(p.debt - p.cash), equity_value: round(p.equity_value), enterprise_value: round(p.enterprise_value), multiples: Object.fromEntries(Object.entries(p.multiples).map(([k, v]) => [k, round(v)])) })) ?? [],
    excluded, gaps: input.peers.length ? excluded.flatMap(p => p.reasons.map(r => `${p.ticker}: ${r}`)) : ["EMPTY_PEERS"],
    statistics: result ? Object.fromEntries(Object.entries(result.statistics).map(([k, v]) => [k, { count: accepted.length, ...Object.fromEntries(Object.entries(v).map(([s, n]) => [s, round(n)])) }])) : {},
  };
}
export type CompsOutput = ReturnType<typeof calculate>;
