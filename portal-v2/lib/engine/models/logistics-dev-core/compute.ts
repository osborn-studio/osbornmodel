import {
  safeXirr,
  parseDate,
  addMonths,
  fmtDate,
  type DatedFlow,
} from "../../finance";
import type { ComputeResult, Inputs, SensitivityGrid, WaterfallTier } from "../../types";
import { LOGI_DEFAULTS, LOGI_HURDLES, LOGI_PROMOTES } from "./defaults";

function n(i: Inputs, k: string): number {
  const v = i[k] ?? LOGI_DEFAULTS[k];
  return typeof v === "string" ? parseFloat(v) : (v as number);
}
function s(i: Inputs, k: string): string {
  return String(i[k] ?? LOGI_DEFAULTS[k]);
}

interface LogiCore {
  landSubtotal: number;
  constructionSubtotal: number;
  totalDevCost: number;
  noiStab: number; // 稳定年 NOI（pre-AM）
  yoc: number;
  exitForwardNoi: number;
  exitValue: number;
  totalEquity: number;
  constrLoan: number;
  opLoan: number;
  projectEquityFlows: DatedFlow[];
  table: { date: Date; label: string; dev: number; noi: number; debt: number; equity: number }[];
}

function core(inputs: Inputs): LogiCore {
  // ---- 成本 ----
  const landCost = n(inputs, "land_cost_per_mu") * n(inputs, "land_mu");
  const deed = landCost * n(inputs, "deed_stamp");
  const landSubtotal = landCost + deed;
  const gfa = n(inputs, "gfa");
  const construction = n(inputs, "construction_psm") * gfa;
  const dm = construction * n(inputs, "dm_fee");
  const constructionSubtotal = construction + dm;
  const broker = n(inputs, "broker_dd_misc");
  const totalDevCost = landSubtotal + constructionSubtotal + broker;

  // ---- 稳定 NOI / YoC ----
  const gla = n(inputs, "gla");
  const effRent = n(inputs, "rent_effective_gla");
  const stabOcc = n(inputs, "stabilized_occupancy");
  const rentGrowth = n(inputs, "rent_growth");
  const effRentAnnual = effRent * gla * 365 * stabOcc;
  const urbanReTax = n(inputs, "urban_re_tax");
  const propertyExp = n(inputs, "property_expense") * gla * 365;
  const insurance = n(inputs, "insurance_psm") * gla;
  const landUse = n(inputs, "land_use_tax") * gfa;
  const company = n(inputs, "company_opex");
  const penalty = n(inputs, "annual_tax_penalty");
  const amFee = n(inputs, "am_fee");

  const opCostFixed = propertyExp + insurance + landUse + company + penalty;
  const noiStab = effRentAnnual * (1 - urbanReTax) - opCostFixed; // pre-AM（YoC 口径）
  const yoc = noiStab / totalDevCost;
  const noiAfterAm = noiStab * (1 - amFee);

  // ---- 时间轴 ----
  const landDate = parseDate(s(inputs, "land_date"));
  const constrStart = parseDate(s(inputs, "construction_start"));
  const constrMonths = Math.max(1, Math.round(n(inputs, "construction_months")));
  const opsStart = parseDate(s(inputs, "operations_start"));
  const leaseupMonths = Math.max(1, Math.round(n(inputs, "leaseup_months")));
  const stabDate = parseDate(s(inputs, "stabilization_date"));
  const opDrawDate = parseDate(s(inputs, "op_drawdown_date"));
  const exitDate = parseDate(s(inputs, "exit_date"));

  // ---- 退出估值（退出后 12 个月前瞻 NOI / cap）----
  const exitMethod = s(inputs, "exit_method");
  const exitCap = n(inputs, "exit_cap_rate");
  const yearsStabToExitFwd =
    (exitDate.getTime() - stabDate.getTime()) / 86_400_000 / 365 + 1; // 前瞻一年
  const exitForwardNoi = noiStab * Math.pow(1 + rentGrowth, Math.max(0, yearsStabToExitFwd));
  const dispositionCost = n(inputs, "disposition_cost");
  const exitValue =
    exitMethod === "cap_rate"
      ? exitCap > 0
        ? exitForwardNoi / exitCap
        : 0
      : n(inputs, "exit_price") > 0
        ? n(inputs, "exit_price")
        : totalDevCost * Math.pow(1 + n(inputs, "price_growth"), n(inputs, "hold_years"));

  // ---- 逐月桶 ----
  type Bucket = { dev: number; noi: number };
  const buckets = new Map<number, Bucket>();
  const ensure = (d: Date): Bucket => {
    const k = d.getTime();
    let b = buckets.get(k);
    if (!b) {
      b = { dev: 0, noi: 0 };
      buckets.set(k, b);
    }
    return b;
  };

  // 开发支出：土地 + 杂费于拿地日；建安+DM 施工期线性摊
  ensure(landDate).dev -= landSubtotal + broker;
  const perMonthConstr = constructionSubtotal / constrMonths;
  for (let i = 0; i < constrMonths; i++) ensure(addMonths(constrStart, i)).dev -= perMonthConstr;

  // 运营 NOI：从运营起始到退出，租满前按出租率爬坡线性
  const taxRate = n(inputs, "cit"); // 简化：对 NOI 计 CIT
  let cur = new Date(opsStart.getTime());
  let opMonth = 0;
  while (cur.getTime() <= exitDate.getTime()) {
    const ramp = Math.min(1, (opMonth + 1) / leaseupMonths); // 0..1
    const yearsFromStab = (cur.getTime() - stabDate.getTime()) / 86_400_000 / 365;
    const grown = noiAfterAm * Math.pow(1 + rentGrowth, Math.max(0, yearsFromStab));
    const monthlyNoi = (grown / 12) * ramp;
    ensure(cur).noi += monthlyNoi * (1 - taxRate);
    cur = addMonths(cur, 1);
    opMonth++;
  }

  // ---- 债务层 ----
  const constrLtc = n(inputs, "constr_ltc");
  const constrRate = n(inputs, "constr_rate");
  const constrFeePct = n(inputs, "constr_fee");
  const constrLoanCap = constrLtc * totalDevCost;
  const opLtv = n(inputs, "op_ltv");
  const opValuation = n(inputs, "op_valuation");
  const opLoan = opLtv * opValuation;
  const opRate = n(inputs, "op_rate");
  const opFeePct = n(inputs, "op_fee");

  const sortedKeys = [...buckets.keys()].sort((a, b) => a - b);
  const debtByKey = new Map<number, number>();

  // 施工贷：按 LTC 为开发支出配资，至额度用尽；利息按月计提资本化
  let constrBal = 0;
  let constrDrawn = 0;
  let constrFeeCharged = false;
  const opDrawKey = opDrawDate.getTime();
  let opDrawn = false;
  let opBal = 0;

  for (const k of sortedKeys) {
    const b = buckets.get(k)!;
    const d = new Date(k);
    let debt = 0;

    // 施工贷利息
    if (constrBal > 0) constrBal += (constrBal * constrRate) / 12;
    // 经营贷利息
    if (opBal > 0) opBal += (opBal * opRate) / 12;

    // 开发支出配资
    const devOut = -b.dev;
    if (devOut > 0 && constrDrawn < constrLoanCap) {
      let draw = constrLtc * devOut;
      if (constrDrawn + draw > constrLoanCap) draw = constrLoanCap - constrDrawn;
      constrDrawn += draw;
      constrBal += draw;
      debt += draw;
      if (!constrFeeCharged && draw > 0) {
        debt -= constrFeePct * constrLoanCap;
        constrFeeCharged = true;
      }
    }

    // 经营贷再融资：提款日偿还施工贷余额，返还剩余给股本
    if (!opDrawn && k >= opDrawKey) {
      debt += opLoan; // 提款流入
      debt -= opFeePct * opLoan; // 手续费
      const repay = Math.min(constrBal, opLoan);
      constrBal -= repay;
      debt -= repay; // 偿还施工贷
      opBal += opLoan;
      opDrawn = true;
    }

    debtByKey.set(k, debt);
  }
  // 退出日清偿剩余债务
  {
    const k = exitDate.getTime();
    const remainingDebt = constrBal + opBal;
    debtByKey.set(k, (debtByKey.get(k) ?? 0) - remainingDebt);
  }

  // ---- 退出现金（无杠杆口径，计入 CGT）----
  const cgt = n(inputs, "cgt_wht");
  const exitGain = Math.max(0, exitValue * (1 - dispositionCost) - totalDevCost);
  const exitNet = exitValue * (1 - dispositionCost) - exitGain * cgt;
  ensure(exitDate).noi += exitNet;

  // ---- 组装项目股本现金流 ----
  const projectEquityFlows: DatedFlow[] = [];
  const table: LogiCore["table"] = [];
  for (const k of [...buckets.keys()].sort((a, b) => a - b)) {
    const b = buckets.get(k)!;
    const d = new Date(k);
    const debt = debtByKey.get(k) ?? 0;
    const equity = b.dev + b.noi + debt;
    if (Math.abs(equity) > 1e-6) projectEquityFlows.push({ date: d, amount: equity });
    table.push({ date: d, label: fmtDate(d), dev: b.dev, noi: b.noi, debt, equity });
  }

  const totalEquity = projectEquityFlows
    .filter((f) => f.amount < 0)
    .reduce((s2, f) => s2 + -f.amount, 0);

  return {
    landSubtotal,
    constructionSubtotal,
    totalDevCost,
    noiStab,
    yoc,
    exitForwardNoi,
    exitValue,
    totalEquity,
    constrLoan: constrLoanCap,
    opLoan,
    projectEquityFlows,
    table,
  };
}

function sumIn(f: DatedFlow[]) {
  return f.filter((x) => x.amount > 0).reduce((s2, x) => s2 + x.amount, 0);
}
function sumOut(f: DatedFlow[]) {
  return f.filter((x) => x.amount < 0).reduce((s2, x) => s2 + -x.amount, 0);
}

/** 五级欧式 promote：返还资本 + 优先收益，逐级给运营方提成。 */
function waterfall(
  cf: LogiCore,
  fundPct: number,
  opPct: number,
): { tiers: WaterfallTier[]; fundFlows: DatedFlow[]; opFlows: DatedFlow[] } {
  const contributions = cf.projectEquityFlows.filter((f) => f.amount < 0);
  const distributions = cf.projectEquityFlows.filter((f) => f.amount > 0);
  const totalDist = distributions.reduce((s2, f) => s2 + f.amount, 0);
  const exitDate = distributions.length
    ? distributions[distributions.length - 1].date
    : cf.projectEquityFlows[cf.projectEquityFlows.length - 1].date;

  // 基金(LP)出资按份额分摊
  const fundContribs: DatedFlow[] = contributions.map((f) => ({ date: f.date, amount: f.amount * fundPct }));
  const opContribs: DatedFlow[] = contributions.map((f) => ({ date: f.date, amount: f.amount * opPct }));
  const fundEquityNominal = -fundContribs.reduce((s2, f) => s2 + f.amount, 0);

  const yearsTo = (d: Date) => (exitDate.getTime() - d.getTime()) / 86_400_000 / 365;
  const fundFV = (rate: number) =>
    fundContribs.reduce((s2, f) => s2 + -f.amount * Math.pow(1 + rate, yearsTo(f.date)), 0);

  let remaining = totalDist;
  let fundTotal = 0;
  let opTotal = 0;

  // 1) 返还资本（pro-rata）
  const capInv = Math.min(remaining, fundEquityNominal);
  fundTotal += capInv;
  remaining -= capInv;
  const opEquityNominal = -opContribs.reduce((s2, f) => s2 + f.amount, 0);
  const capOp = Math.min(remaining, opEquityNominal);
  opTotal += capOp;
  remaining -= capOp;

  // 2) 分级优先收益 + promote（运营方提成）
  let fundReceived = fundTotal;
  const tiers: WaterfallTier[] = [];
  for (let i = 0; i < LOGI_HURDLES.length; i++) {
    const hurdle = LOGI_HURDLES[i];
    const promote = LOGI_PROMOTES[i];
    const target = fundFV(hurdle);
    const needFund = Math.max(0, target - fundReceived);
    let toFund = 0;
    let toOp = 0;
    if (remaining > 0 && needFund > 0) {
      const opCut = promote < 1 ? (needFund * promote) / (1 - promote) : Infinity;
      const tierCash = needFund + opCut;
      if (tierCash <= remaining) {
        toFund = needFund;
        toOp = opCut;
        remaining -= tierCash;
        fundReceived += needFund;
      } else {
        toFund = remaining * (1 - promote);
        toOp = remaining * promote;
        fundReceived += toFund;
        remaining = 0;
      }
    }
    fundTotal += toFund;
    opTotal += toOp;
    tiers.push({ tier: `Tier ${i + 1}`, hurdle, promote, toInvestor: toFund, toDeveloper: toOp });
  }
  if (remaining > 0) {
    tiers[tiers.length - 1].toDeveloper += remaining;
    opTotal += remaining;
    remaining = 0;
  }

  const fundFlows: DatedFlow[] = [...fundContribs, { date: exitDate, amount: fundTotal }];
  const opFlows: DatedFlow[] = [...opContribs, { date: exitDate, amount: opTotal }];
  return { tiers, fundFlows, opFlows };
}

function projectIrr(inputs: Inputs): number {
  return safeXirr(core(inputs).projectEquityFlows) ?? 0;
}

function buildSensitivity(base: Inputs): SensitivityGrid[] {
  const capCols = [0.052, 0.05, 0.049, 0.048, 0.045];
  const constrRows = [3_000, 3_315, 3_600, 3_900];
  const rentRows = [1.4, 1.5, 1.6, 1.713];
  const growthRows = [0.02, 0.03, 0.04, 0.05];
  const holdRows = [3, 4, 5, 6];

  const grid = (rows: number[], key: string) =>
    rows.map((r) => capCols.map((c) => projectIrr({ ...base, [key]: r, exit_cap_rate: c })));

  return [
    { title: "项目杠杆 IRR：建安单价 × 退出 Cap Rate", rowLabel: "建安单价 (RMB/m²)", colLabel: "退出 Cap", rows: constrRows, cols: capCols, values: grid(constrRows, "construction_psm"), metric: "irr", rowFormat: "number", colFormat: "pct" },
    { title: "项目杠杆 IRR：有效租金 × 退出 Cap Rate", rowLabel: "有效租金 (RMB/m²/日)", colLabel: "退出 Cap", rows: rentRows, cols: capCols, values: grid(rentRows, "rent_effective_gla"), metric: "irr", rowFormat: "number", colFormat: "pct" },
    { title: "项目杠杆 IRR：租金增长 × 退出 Cap Rate", rowLabel: "租金增长", colLabel: "退出 Cap", rows: growthRows, cols: capCols, values: grid(growthRows, "rent_growth"), metric: "irr", rowFormat: "pct", colFormat: "pct" },
    { title: "项目杠杆 IRR：持有期 × 退出 Cap Rate", rowLabel: "持有期 (年)", colLabel: "退出 Cap", rows: holdRows, cols: capCols, values: grid(holdRows, "hold_years"), metric: "irr", rowFormat: "number", colFormat: "pct" },
  ];
}

export function computeLogisticsDevCore(inputs: Inputs): ComputeResult {
  const merged: Inputs = { ...LOGI_DEFAULTS, ...inputs };
  const cf = core(merged);

  const projectIrrV = safeXirr(cf.projectEquityFlows) ?? 0;
  const projectMoic = sumIn(cf.projectEquityFlows) / Math.max(1, sumOut(cf.projectEquityFlows));

  const { tiers, fundFlows, opFlows } = waterfall(cf, n(merged, "fund_pct"), n(merged, "op_pct"));
  const fundIrr = safeXirr(fundFlows) ?? 0;
  const fundMoic = sumIn(fundFlows) / Math.max(1, sumOut(fundFlows));
  const opIrr = safeXirr(opFlows) ?? 0;
  const opMoic = sumIn(opFlows) / Math.max(1, sumOut(opFlows));

  const warnings: string[] = [
    `退出 Cap Rate ${(n(merged, "exit_cap_rate") * 100).toFixed(2)}% 是最大回报驱动（建成 YoC ${(cf.yoc * 100).toFixed(1)}% → 压缩至退出 cap）。`,
    "blended（非逐户）租约口径；逐户租约滚动为二期。",
  ];
  if (n(merged, "annual_tax_penalty") > 0)
    warnings.push(`已计入年度税务罚款 ${(n(merged, "annual_tax_penalty") / 1e6).toFixed(1)}M/年（§5C.6 需确认口径）。`);

  const cashflow = cf.table.map((r) => ({
    date: r.label,
    dev: Math.round(r.dev),
    noi: Math.round(r.noi),
    debt: Math.round(r.debt),
    equity: Math.round(r.equity),
  }));

  return {
    outputs: {
      total_dev_cost: cf.totalDevCost,
      total_equity: cf.totalEquity,
      stab_yoc: cf.yoc,
      exit_value: cf.exitValue,
      project_levered_irr: projectIrrV,
      project_levered_moic: projectMoic,
      fund_post_promote_irr: fundIrr,
      fund_post_promote_moic: fundMoic,
      op_partner_irr: opIrr,
      op_partner_moic: opMoic,
      constr_loan: cf.constrLoan,
      op_loan: cf.opLoan,
      noi_stabilized: cf.noiStab,
    },
    cashflow,
    cashflowSeries: [
      { key: "dev", label: "开发支出" },
      { key: "noi", label: "运营/退出净额" },
      { key: "debt", label: "债务" },
      { key: "equity", label: "项目股本净额" },
    ],
    sensitivity: buildSensitivity(merged),
    waterfall: tiers,
    warnings,
  };
}
