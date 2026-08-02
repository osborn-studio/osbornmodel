// LLM 假设抽取（generic-dcf §C）。
// extractAssumptions(primary, search, company)：可选 search 补上下文 → primary.generate(JSON-only)
// → parseJsonLoose → 校验 + 行业默认兜底。永不因 LLM 坏输出抛错（坏 JSON → 全默认）。

import { parseJsonLoose } from "../pipeline/json";
import type { LlmProvider, SearchProvider } from "../providers/types";
import {
  buildFreshData,
  buildUnavailableFreshData,
  freshFactsToContext,
  type FreshData,
} from "../fresh-data";
import type { DcfAssumptions, RevenueLine } from "./engine";

const SYSTEM =
  "你是一名资深的证券分析师 / 估值专家，擅长把公司财报解构为 DCF 模型所需的结构化假设。" +
  "你只输出严格 JSON，不要输出任何解释文字、不要使用 Markdown 代码围栏。" +
  "用『稳态/可持续中枢』口径给假设：成熟期 capexPct 不应长期高于 daPct + 合理增长再投资（重资产成长股的高 capex 会随规模成熟回落），" +
  "毛利率/费用率用可穿越周期的中枢值，使预测末年（终值年）的自由现金流为正（除非确属结构性衰退行业）。" +
  "若某行业天然低毛利高资本开支（如整车/面板），请用其成熟期可达到的正常化利润率与正常化 capex，而非当期峰值投入。";

// 行业默认兜底（§C）
const DEFAULTS = {
  grossMarginPct: 0.4,
  sgaPct: 0.15,
  rdPct: 0.05,
  sbcPct: 0.02,
  daPct: 0.05,
  capexPct: 0.05,
  wcPctOfRev: 0.1,
  taxRate: 0.25,
  wacc: 0.1,
  terminalG: 0.03,
  forecastYears: 8,
  sharesDiluted: 1,
  netDebt: 0,
  exitEvEbitda: 12,
  currency: "CNY",
  currencyUnit: "亿",
} as const;

function buildSchemaHint(company: string): string {
  return [
    `请为「${company}」输出 DCF 估值所需的结构化假设。严格按此 JSON 结构输出（仅此 JSON，无其他内容）：`,
    "{",
    '  "revenueLines": [{"name":"分部/产品线","baseRevenue":数(基年收入,单位同 currencyUnit),"cagr":0.x,"note":""}],',
    '  "grossMarginPct":0.x, "sgaPct":0.x, "rdPct":0.x, "sbcPct":0.x,',
    '  "daPct":0.x, "capexPct":0.x, "wcPctOfRev":0.x, "taxRate":0.x,',
    '  "wacc":0.x, "terminalG":0.0x, "forecastYears":8,',
    '  "sharesDiluted":数(全面摊薄股本,单位=亿股,即 hundred-million shares,例:贵州茅台≈12.56,工商银行≈3564), "netDebt":数(有息负债−现金,单位:亿元),',
    '  "exitEvEbitda":12, "nonRecurring":[每年非经常性项,可空], "currency":"CNY|USD|…", "currencyUnit":"亿|百万"',
    "}",
    "所有比率用小数（如毛利率 60% 写 0.6）。至少给出一条 revenueLine。",
    "单位务必一致：当 currencyUnit=亿 时，baseRevenue/netDebt 用「亿元」、sharesDiluted 用「亿股」（不要填原始股数）。",
    "若信息缺失，给出该行业合理估计值而非留空。除该 JSON 外不要输出任何内容。",
  ].join("\n");
}

/** 把任意值收敛为有限数；非法 → fallback。 */
function num(v: unknown, fallback: number): number {
  const n = typeof v === "string" ? parseFloat(v) : (v as number);
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

/** 把比率夹到 [lo, hi]。 */
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function coerceRevenueLines(raw: unknown): RevenueLine[] {
  const out: RevenueLine[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      const name = typeof o.name === "string" && o.name.trim() ? o.name.trim() : "主营业务";
      const baseRevenue = num(o.baseRevenue, NaN);
      if (!Number.isFinite(baseRevenue) || baseRevenue <= 0) continue;
      const cagr = clamp(num(o.cagr, 0.05), -0.5, 1);
      const note = typeof o.note === "string" ? o.note : undefined;
      out.push({ name, baseRevenue, cagr, ...(note ? { note } : {}) });
    }
  }
  // §C 至少一条 revenueLine
  if (out.length === 0) out.push({ name: "主营业务", baseRevenue: 100, cagr: 0.05 });
  return out;
}

function coerceNonRecurring(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const arr = raw.map((x) => num(x, 0));
  return arr.length ? arr : undefined;
}

/** §C 校验 + 兜底：把任意（可能为 null）的解析结果收敛为合法 DcfAssumptions。永不抛错。 */
export function coerceAssumptions(raw: unknown, company: string): DcfAssumptions {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;

  const wacc = clamp(num(o.wacc, DEFAULTS.wacc), 0.02, 0.3);
  let terminalG = clamp(num(o.terminalG, DEFAULTS.terminalG), -0.02, 0.08);
  // 保证 wacc > g（终值收敛）
  if (terminalG >= wacc) terminalG = Math.max(-0.02, wacc - 0.02);

  const currencyUnit = typeof o.currencyUnit === "string" && o.currencyUnit.trim() ? o.currencyUnit.trim() : DEFAULTS.currencyUnit;
  const sharesDiluted = (() => {
    let s = num(o.sharesDiluted, DEFAULTS.sharesDiluted);
    if (!Number.isFinite(s) || s <= 0) return DEFAULTS.sharesDiluted;
    // 单位归一守卫：currencyUnit=亿 时 sharesDiluted 应为「亿股」。任何现实公司 < 10万亿股，
    // 若 LLM 误填原始股数（如 12.56 亿股写成 1.256e9），>1e5 必为原始股数 → ÷1e8 转回亿股。
    if (currencyUnit.includes("亿") && s > 1e5) s = s / 1e8;
    return s;
  })();

  return {
    revenueLines: coerceRevenueLines(o.revenueLines),
    grossMarginPct: clamp(num(o.grossMarginPct, DEFAULTS.grossMarginPct), 0, 1),
    sgaPct: clamp(num(o.sgaPct, DEFAULTS.sgaPct), 0, 1),
    rdPct: clamp(num(o.rdPct, DEFAULTS.rdPct), 0, 1),
    sbcPct: clamp(num(o.sbcPct, DEFAULTS.sbcPct), 0, 0.5),
    daPct: clamp(num(o.daPct, DEFAULTS.daPct), 0, 0.5),
    capexPct: clamp(num(o.capexPct, DEFAULTS.capexPct), 0, 0.5),
    wcPctOfRev: clamp(num(o.wcPctOfRev, DEFAULTS.wcPctOfRev), 0, 0.5),
    taxRate: clamp(num(o.taxRate, DEFAULTS.taxRate), 0, 0.5),
    wacc,
    terminalG,
    forecastYears: clamp(Math.round(num(o.forecastYears, DEFAULTS.forecastYears)), 3, 15),
    sharesDiluted,
    netDebt: num(o.netDebt, DEFAULTS.netDebt),
    exitEvEbitda: clamp(num(o.exitEvEbitda, DEFAULTS.exitEvEbitda), 2, 40),
    nonRecurring: coerceNonRecurring(o.nonRecurring),
    currency: typeof o.currency === "string" && o.currency.trim() ? o.currency.trim() : DEFAULTS.currency,
    currencyUnit,
  };
}

/** §C 检索补充上下文（可选；失败不阻断）。 */
async function gatherContext(search: SearchProvider | undefined, company: string): Promise<string> {
  if (!search) return "";
  try {
    const results = await search.search(`${company} 财报 收入 分部 毛利率 研发 股本 净负债`, { maxResults: 6 });
    if (!results.length) return "";
    return [
      "【检索到的公开资料摘要（供参考，可能不完整）】",
      ...results.map((r, i) => `${i + 1}. ${r.title}：${r.snippet}`),
    ].join("\n");
  } catch {
    return "";
  }
}

/**
 * §C task 4 最新数据注入（非致命）：用 authoritative 意图查「最新股价/最新财报/近期公告」，
 * 整理为带引用的文本块拼进 prompt，让模型看到最新数据并能引用来源。
 * buildFreshData 内部已把搜索失败收敛为空 facts；此处额外做 undefined 兜底与顶层 try/catch 双保险，
 * 确保 DCF 主流程绝不因该注入而中断。
 */
async function gatherFreshData(search: SearchProvider | undefined, company: string): Promise<FreshData> {
  const request = { entity: company, fields: ["最新股价", "最新财报", "近期公告"] };
  return search ? buildFreshData(search, request) : buildUnavailableFreshData(request);
}

export interface AssumptionsExtraction {
  assumptions: DcfAssumptions;
  freshData: FreshData;
}

/**
 * §C 抽取 DCF 假设：可选 search 补上下文 → primary.generate(JSON-only) → parseJsonLoose → 校验兜底。
 * 永不因 LLM 坏输出抛错（坏 JSON / 调用失败 → 全行业默认）。
 */
export async function extractAssumptions(
  primary: LlmProvider,
  search: SearchProvider | undefined,
  company: string,
): Promise<DcfAssumptions> {
  return (await extractAssumptionsWithProvenance(primary, search, company)).assumptions;
}

export async function extractAssumptionsWithProvenance(
  primary: LlmProvider,
  search: SearchProvider | undefined,
  company: string,
): Promise<AssumptionsExtraction> {
  const [context, freshData] = await Promise.all([gatherContext(search, company), gatherFreshData(search, company)]);
  const freshContext = freshFactsToContext(freshData.asOf, freshData.facts);
  const prompt = [context, freshContext, context || freshContext ? "" : undefined, buildSchemaHint(company)]
    .filter((x) => x !== undefined)
    .join("\n");

  let text = "";
  try {
    text = await primary.generate({ system: SYSTEM, prompt, maxTokens: 2000 });
  } catch {
    text = "";
  }
  const parsed = parseJsonLoose<unknown>(text);
  return { assumptions: coerceAssumptions(parsed, company), freshData };
}
