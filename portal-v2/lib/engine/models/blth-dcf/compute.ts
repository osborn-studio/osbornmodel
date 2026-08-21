import type { ComputeResult, Inputs, SensitivityGrid } from "../../types";
import { BLTH_DEFAULTS } from "./defaults";
import { buildBlthAudit, type BlthComputeResult } from "./audit";

/**
 * 百利天恒 综合 DCF 估值（blth-dcf）——创新药 BL-B01D1/iza-bren 自下而上 DCF。
 * 预测窗：2026E–2034E（9 年，t=0..8）。货币：¥ 亿。
 * 全部公式见各 section 注释；与《v6.38.xlsx》逐项核对（黄金值见 tests/blth-dcf.golden.test.ts §J）。
 *
 * 校准说明：经原型核对，规格 §A 参数表 + §B ramp + §C 定价 schedule 直接复现 Excel
 * 内嵌黄金收入流（total / CN_NSCLC / CN区2033 / US区2034 全部命中，无需任何 launchIdx/
 * nrdlIdx/ramp 索引微调）。故本实现完全采用 §A 表中的内置常量。
 */

const YEARS = 9; // 2026..2034
const FIRST_YEAR = 2026;

function n(inputs: Inputs, key: string): number {
  const v = inputs[key] ?? BLTH_DEFAULTS[key];
  return typeof v === "string" ? parseFloat(v) : (v as number);
}

// §B 市占率爬坡（占 ceiling 的比例，按上市后第 0,1,2… 年）
const RAMP = [0.1, 0.25, 0.45, 0.65, 0.82, 1.0, 1.0, 1.0, 1.0];

// 内置 schedule 常量（§E/§F），9 年对齐 2026..2034
const RD_EARLY = [17.18, 18.9, 20.79]; // 2026-2028 研发费用绝对值（亿元，负计入）
const CAPEX_PCT = [0.15, 0.12, 0.1, 0.08, 0.08, 0.06, 0.06, 0.05, 0.05]; // capex 占收入比
const PRICE_DECAY = 0.98; // NRDL 后每年 −2%
const FA0 = 5.5; // 期初固定资产（2025 末，亿元）
const DEP_RATE = 0.08; // 折旧率
const WC_PCT = 0.1; // 营运资本占收入变动比
const REV_PREV = 25.2; // 2025 营业收入（亿元，用于首年 ΔWC 基线）

// §A 每适应症内置参数（默认值复现 Excel；t=0 即 2026）。
// ceiling / launchPrice 由暴露输入覆盖（key: <id>_ceiling / <id>_launchPrice）。
interface IndicParam {
  id: string;
  label: string;
  region: "CN" | "US";
  cases0: number;
  caseGrowth: number;
  sysTx: number;
  subtype: number;
  line: number;
  ceilingKey: string;
  priceKey: string;
  launchIdx: number;
  currency: "CNY" | "USD";
  nrdlIdx: number; // 99 = 预测窗外（US，IRA 近似不降）
  nrdlCut: number;
  bmsSplit: number; // US ×0.5（BMS 分成），CN ×1.0
}

const INDICATIONS: IndicParam[] = [
  { id: "cn_nsclc", label: "CN 非小细胞肺癌", region: "CN", cases0: 850000, caseGrowth: 0.01, sysTx: 0.65, subtype: 0.45, line: 0.55, ceilingKey: "cn_nsclc_ceiling", priceKey: "cn_nsclc_launchPrice", launchIdx: 1, currency: "CNY", nrdlIdx: 3, nrdlCut: 0.45, bmsSplit: 1.0 },
  { id: "cn_breast", label: "CN 乳腺癌", region: "CN", cases0: 420000, caseGrowth: 0.01, sysTx: 0.65, subtype: 0.45, line: 0.25, ceilingKey: "cn_breast_ceiling", priceKey: "cn_breast_launchPrice", launchIdx: 2, currency: "CNY", nrdlIdx: 4, nrdlCut: 0.45, bmsSplit: 1.0 },
  { id: "cn_npc", label: "CN 鼻咽癌", region: "CN", cases0: 62000, caseGrowth: 0.005, sysTx: 0.7, subtype: 0.3, line: 0.5, ceilingKey: "cn_npc_ceiling", priceKey: "cn_npc_launchPrice", launchIdx: 1, currency: "CNY", nrdlIdx: 3, nrdlCut: 0.45, bmsSplit: 1.0 },
  { id: "us_nsclc", label: "US 非小细胞肺癌", region: "US", cases0: 235000, caseGrowth: 0.005, sysTx: 0.75, subtype: 0.18, line: 0.35, ceilingKey: "us_nsclc_ceiling", priceKey: "us_nsclc_launchPrice", launchIdx: 3, currency: "USD", nrdlIdx: 99, nrdlCut: 0.7, bmsSplit: 0.5 },
  { id: "us_breast", label: "US 乳腺癌", region: "US", cases0: 310000, caseGrowth: 0.005, sysTx: 0.75, subtype: 0.45, line: 0.2, ceilingKey: "us_breast_ceiling", priceKey: "us_breast_launchPrice", launchIdx: 3, currency: "USD", nrdlIdx: 99, nrdlCut: 0.7, bmsSplit: 0.5 },
];

/**
 * §A–C 单适应症自下而上收入流（¥亿，已含 bmsSplit / 汇率换算）。
 * patients[t] = cases0×(1+caseGrowth)^t × sysTx × subtype × line × (ceiling × ramp[t-launchIdx])
 * priceCNY[t] 见 §C 定价 schedule；rev亿[t] = patients[t] × priceCNY[t] / 1e8 × bmsSplit（USD价×exchange）。
 */
function indicationRevenue(p: IndicParam, inputs: Inputs): number[] {
  const ceiling = n(inputs, p.ceilingKey);
  const launchPrice = n(inputs, p.priceKey);
  const exchange = n(inputs, "exchange");

  // §C 定价 schedule（币种内）
  const price: number[] = [];
  for (let t = 0; t < YEARS; t++) {
    if (t < p.launchIdx) price.push(0);
    else if (t === p.launchIdx) price.push(launchPrice); // 上市价
    else if (t < p.nrdlIdx) price.push(launchPrice); // 维持上市价
    else if (t === p.nrdlIdx) price.push(price[t - 1] * p.nrdlCut); // NRDL 降价
    else price.push(price[t - 1] * PRICE_DECAY); // NRDL 后 −2%/年
  }

  const rev: number[] = [];
  for (let t = 0; t < YEARS; t++) {
    const cases = p.cases0 * Math.pow(1 + p.caseGrowth, t);
    const share = t < p.launchIdx ? 0 : ceiling * RAMP[t - p.launchIdx]; // §B
    const patients = cases * p.sysTx * p.subtype * p.line * share;
    const priceCNY = p.currency === "USD" ? price[t] * exchange : price[t];
    rev.push((patients * priceCNY) / 1e8 * p.bmsSplit);
  }
  return rev;
}

export interface BLTHCore {
  years: number[]; // 2026..2034
  perIndic: Record<string, number[]>; // 每适应症收入流（¥亿）
  totalRev: number[]; // §D 创新药收入合计
  cnRev: number[]; // CN 区小计
  usRev: number[]; // US 区小计
  generics: number[]; // 仿制药收入
  rev: number[]; // 营业收入 = totalRev + generics
  np: number[]; // 净利润
  ebit: number[]; // EBIT
  capex: number[]; // 资本开支
  da: number[]; // 折旧摊销
  dWc: number[]; // ΔWC
  fcf: number[]; // 自由现金流
  df: number[]; // mid-year 折现因子
  pvFcf: number; // Σ PV(FCF)
  tv: number; // 终值
  pvTv: number; // PV(终值)
  ev: number; // 企业价值
  equity: number; // 股权价值
  perShare: number; // 每股价值（¥）
}

/** §A-D 自下而上收入 + OpModel + DCF 核心（audit.ts 消费；公式与数值自 1.0.0 起未变）。 */
export function core(inputs: Inputs): BLTHCore {
  const wacc = n(inputs, "wacc");
  const g = n(inputs, "g");
  const grossMargin = n(inputs, "gross_margin");
  const sgaPct = n(inputs, "sga_pct");
  const mgmtPct = n(inputs, "mgmt_pct");
  const rdPct = n(inputs, "rd_pct");
  const taxRate = n(inputs, "tax_rate");
  const genericsBase = n(inputs, "generics_base");

  const years = Array.from({ length: YEARS }, (_, t) => FIRST_YEAR + t);

  // §A–D 自下而上收入 + 分区汇总
  const perIndic: Record<string, number[]> = {};
  for (const p of INDICATIONS) perIndic[p.id] = indicationRevenue(p, inputs);

  const totalRev: number[] = [];
  const cnRev: number[] = [];
  const usRev: number[] = [];
  for (let t = 0; t < YEARS; t++) {
    let tt = 0, c = 0, u = 0;
    for (const p of INDICATIONS) {
      const v = perIndic[p.id][t];
      tt += v;
      if (p.region === "CN") c += v;
      else u += v;
    }
    totalRev.push(tt);
    cnRev.push(c);
    usRev.push(u);
  }

  // §E OpModel → 净利润（全部 ¥亿）
  // 仿制药 schedule：以 genericsBase 为 2026 起点，按 Excel 递减序列等比缩放。
  const genericsRatio = [1.0, 0.9, 0.8, 0.7, 0.6, 0.5, 0.45, 0.4, 0.35]; // 默认 base=2.0 → [2.0,1.8,1.6,1.4,1.2,1.0,0.9,0.8,0.7]
  const generics = genericsRatio.map((r) => genericsBase * r);

  const rev: number[] = [];
  const ebit: number[] = [];
  const np: number[] = [];
  for (let t = 0; t < YEARS; t++) {
    const r = totalRev[t] + generics[t]; // 营业收入
    const grossProfit = r * grossMargin; // 毛利
    const sga = -r * sgaPct; // 销售费用（负）
    const mgmt = -r * mgmtPct; // 管理费用（负）
    const rd = t < RD_EARLY.length ? -RD_EARLY[t] : -r * rdPct; // 研发费用（负）：2026-28 绝对值，2029+ 占收入比
    const ebitT = grossProfit + sga + mgmt + rd;
    const tax = ebitT > 0 ? -ebitT * taxRate : 0; // 所得税（仅盈利计税）
    const npT = ebitT + tax;
    rev.push(r);
    ebit.push(ebitT);
    np.push(npT);
  }

  // §F CapEx / D&A
  const capex: number[] = [];
  const da: number[] = [];
  let faBegin = FA0;
  for (let t = 0; t < YEARS; t++) {
    const cap = rev[t] * CAPEX_PCT[t];
    const dep = (faBegin + cap / 2) * DEP_RATE; // 半年法折旧
    const faEnd = faBegin + cap - dep;
    capex.push(cap);
    da.push(dep);
    faBegin = faEnd;
  }

  // §F ΔWC：rev 变动 × wcPct（仅取正向占用），首年基线 = 2025 收入。
  const dWc: number[] = [];
  for (let t = 0; t < YEARS; t++) {
    const prev = t === 0 ? REV_PREV : rev[t - 1];
    dWc.push(Math.max(0, (rev[t] - prev) * WC_PCT));
  }

  // §G DCF（mid-year）
  // FCF[t] = NP + D&A − CapEx − ΔWC；折现期 n=t+0.5；df=1/(1+wacc)^n。
  const fcf: number[] = [];
  const df: number[] = [];
  let pvFcf = 0;
  for (let t = 0; t < YEARS; t++) {
    const f = np[t] + da[t] - capex[t] - dWc[t];
    const period = t + 0.5; // mid-year convention
    const d = 1 / Math.pow(1 + wacc, period);
    fcf.push(f);
    df.push(d);
    pvFcf += f * d;
  }

  // 终值（Gordon）：TV = FCF[末年] × (1+g)/(wacc−g)；PV(TV)=TV×df[末年]。
  const tv = (fcf[YEARS - 1] * (1 + g)) / (wacc - g);
  const pvTv = tv * df[YEARS - 1];

  const ev = pvFcf + pvTv;
  const netDebtAdj = n(inputs, "net_debt_adj");
  const hkIpo = n(inputs, "hk_ipo");
  const equity = ev + netDebtAdj + hkIpo;
  const shares = n(inputs, "shares");
  const perShare = shares > 0 ? equity / shares : 0;

  return { years, perIndic, totalRev, cnRev, usRev, generics, rev, np, ebit, capex, da, dWc, fcf, df, pvFcf, tv, pvTv, ev, equity, perShare };
}

function perShareOf(inputs: Inputs): number {
  return core(inputs).perShare;
}

// §G WACC × g 敏感性网格（每股价值）
function buildSensitivity(base: Inputs): SensitivityGrid[] {
  const waccRows = [0.07, 0.085, 0.1, 0.115, 0.13];
  const gCols = [0.01, 0.02, 0.03, 0.04, 0.05];
  const values = waccRows.map((w) =>
    gCols.map((gg) => perShareOf({ ...base, wacc: w, g: gg })),
  );
  return [
    {
      title: "每股价值（¥）：WACC × 永续增长 g",
      rowLabel: "WACC",
      colLabel: "永续增长 g",
      rows: waccRows,
      cols: gCols,
      values,
      metric: "moic", // 复用现有敏感性渲染（数值表）
      rowFormat: "pct",
      colFormat: "pct",
    },
  ];
}

export function computeBlthDcf(inputs: Inputs): BlthComputeResult {
  const merged: Inputs = { ...BLTH_DEFAULTS, ...inputs };
  const c = core(merged);

  const peakRevenue = c.totalRev[YEARS - 1]; // 2034
  const cnPeak = Math.max(...c.cnRev);
  const usPeak = Math.max(...c.usRev);
  const wacc = n(merged, "wacc");

  // 隐含倍数：EV / 2034 收入
  const impliedNpv2034 = peakRevenue > 0 ? c.ev / peakRevenue : 0;

  // 逐年现金流表（驱动现有图表/表格）
  const cashflow = c.years.map((yr, t) => ({
    date: `${yr}-12-31`,
    label: `${yr}E`,
    revenue: round2(c.rev[t]),
    np: round2(c.np[t]),
    fcf: round2(c.fcf[t]),
    discounted: round2(c.fcf[t] * c.df[t]),
  }));

  const warnings: string[] = [
    "早期净利润为负（研发高投入期 2026-2028），DCF 已含其现金流拖累。",
    "净负债口径同 Excel：netDebtAdj 直接加到 EV（有息负债 − 现金），不另设股权桥。",
    "US 区 IRA 降价在预测窗（2034）外，近似为上市后维持两年再 −2%/年；CN 含 NRDL 一次性降价。",
    "终值采用 Gordon 永续增长（mid-year 折现），对 wacc−g 敏感，详见敏感性网格。",
  ];

  // WP-28 审计层：checks/贡献/结构化 warnings 全部由已算出的 c 与 sensitivity 推导，
  // 不重算任何公式，outputs / cashflow / sensitivity 数值与 1.0.0 逐位一致。
  const sensitivity = buildSensitivity(merged);
  // overrides = 用户显式提交的输入（不含默认填充）：audit 用它判断默认基线 lineage。
  const audit = buildBlthAudit(merged, c, INDICATIONS, sensitivity, inputs);
  warnings.push(...audit.structuredWarnings.map((w) => w.message));

  return {
    outputs: {
      peak_revenue: peakRevenue,
      cn_peak: cnPeak,
      us_peak: usPeak,
      ev: c.ev,
      equity_value: c.equity,
      per_share: c.perShare,
      pv_fcf: c.pvFcf,
      pv_terminal: c.pvTv,
      tv: c.tv,
      wacc,
      implied_npv_2034rev: impliedNpv2034,
    },
    cashflow,
    cashflowSeries: [
      { key: "revenue", label: "营业收入" },
      { key: "np", label: "净利润" },
      { key: "fcf", label: "自由现金流 FCF" },
      { key: "discounted", label: "折现后 FCF" },
    ],
    sensitivity,
    waterfall: [],
    warnings,
    checks: audit.checks,
    structuredWarnings: audit.structuredWarnings,
    contributions: audit.contributions,
    sources: audit.sources,
  };
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
