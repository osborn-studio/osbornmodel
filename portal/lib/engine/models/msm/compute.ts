import {
  xirr,
  safeXirr,
  parseDate,
  addMonths,
  fmtDate,
  type DatedFlow,
} from "../../finance";
import type { ComputeResult, Inputs, SensitivityGrid, WaterfallTier } from "../../types";
import { MSM_DEFAULTS, MSM_HURDLES, MSM_PROMOTES } from "./defaults";

/** 把 Inputs 合并默认值并取数。 */
function n(inputs: Inputs, key: string): number {
  const v = inputs[key] ?? MSM_DEFAULTS[key];
  return typeof v === "string" ? parseFloat(v) : (v as number);
}
function s(inputs: Inputs, key: string): string {
  const v = inputs[key] ?? MSM_DEFAULTS[key];
  return String(v);
}

interface CoreFlows {
  // 标量
  landAcqTotal: number;
  constructionBase: number;
  totalConstruction: number;
  totalCost: number;
  exitProceeds: number;
  salesCommissionTotal: number;
  gstAmount: number;
  loanAmount: number;
  facilityFee: number;
  interestTotal: number;
  financingCosts: number;
  totalEquityLevered: number;
  effTaxRate: number;
  // 时间序列（DatedFlow）
  unleveredAfterTax: DatedFlow[];
  leveredEquityAfterTax: DatedFlow[];
  // 用于展示的逐月表
  table: { date: Date; land: number; construction: number; sales: number; commission: number; debt: number; unleveredNet: number; leveredNet: number }[];
  // 派生
  unleveredPretaxProfit: number;
  leveredPretaxProfit: number;
}

/**
 * 计算核心：根据输入构建逐月现金流并返回所有时间序列与标量。
 * sensitivity 与主计算共用此函数。
 */
function core(inputs: Inputs): CoreFlows {
  const landCost = n(inputs, "land_cost");
  const acqCommission = n(inputs, "acq_commission");
  const stampDuty = n(inputs, "stamp_duty");
  const depositPct = n(inputs, "land_deposit_pct");
  const hardCost = n(inputs, "hard_cost");
  const softCost = n(inputs, "soft_cost");
  const constructionProfit = n(inputs, "construction_profit");
  const dmFee = n(inputs, "dm_fee");

  const condoPrice = n(inputs, "condo_price_psm");
  const condoUnits = n(inputs, "condo_units");
  const condoUnitArea = n(inputs, "condo_unit_area");
  const condoSalesPerMonth = Math.max(1, n(inputs, "condo_sales_per_month"));
  const retailPrice = n(inputs, "retail_price_psm");
  const retailUnits = n(inputs, "retail_units");
  const retailArea = n(inputs, "retail_area");
  const salesCommission = n(inputs, "sales_commission");
  const gstRate = n(inputs, "gst");
  const applyGST = s(inputs, "applyGST") === "on";

  const loanLtc = n(inputs, "loan_ltc");
  const interestRate = n(inputs, "interest_rate");
  const facilityFeePct = n(inputs, "facility_fee");
  const investorEquity = n(inputs, "investor_equity");

  const cit = n(inputs, "cit");
  const wht = n(inputs, "withholding_tax");
  const tradingTax = n(inputs, "trading_tax");
  const viaTradingPct = n(inputs, "distributed_via_trading");
  const retainedPct = n(inputs, "retained_onshore");

  const delayMonths = Math.max(0, Math.round(n(inputs, "delay_months")));

  // ---- 派生标量 (§5.2) ----
  const landAcqTotal = landCost * (1 + acqCommission + stampDuty);
  const constructionBase = hardCost + softCost;
  const totalConstruction = constructionBase * (1 + constructionProfit + dmFee);
  const totalCost = landAcqTotal + totalConstruction;
  const condoRevenue = condoUnits * condoPrice * condoUnitArea;
  const retailRevenue = retailUnits * retailPrice * retailArea;
  const exitProceeds = condoRevenue + retailRevenue;
  const salesCommissionTotal = salesCommission * exitProceeds;
  const gstAmount = applyGST ? gstRate * exitProceeds : 0;
  const loanAmount = totalCost * loanLtc;
  const facilityFee = facilityFeePct * loanAmount;

  // ---- 有效税率（规格税务层折算）----
  // 90% 经贸易分配（交易税）+ 10% 境内留存（CIT 后再预提）
  const effTaxRate =
    viaTradingPct * tradingTax + retainedPct * (1 - (1 - cit) * (1 - wht));

  // ---- 时间轴 ----
  const depositDate = parseDate(s(inputs, "land_deposit_date"));
  const settleDate = parseDate(s(inputs, "land_settle_date"));
  const constructionStart = addMonths(parseDate(s(inputs, "construction_start")), delayMonths);
  const constructionMonths = Math.max(1, Math.round(n(inputs, "construction_months")));
  const completion = addMonths(parseDate(s(inputs, "completion_date")), delayMonths);
  const exitDate = addMonths(parseDate(s(inputs, "exit_date")), delayMonths);

  // 逐月构建：用 Map<时间戳, 累加>
  type Bucket = { land: number; construction: number; sales: number; commission: number };
  const buckets = new Map<number, Bucket>();
  const keyOf = (d: Date) => d.getTime();
  const ensure = (d: Date): Bucket => {
    const k = keyOf(d);
    let b = buckets.get(k);
    if (!b) {
      b = { land: 0, construction: 0, sales: 0, commission: 0 };
      buckets.set(k, b);
    }
    return b;
  };

  // 1) 土地：定金 + 结算尾款（含佣金、契税）
  const depositAmt = landCost * depositPct;
  ensure(depositDate).land -= depositAmt;
  ensure(settleDate).land -= landAcqTotal - depositAmt;

  // 2) 建安：施工期内线性摊
  const perMonthConstruction = totalConstruction / constructionMonths;
  for (let i = 0; i < constructionMonths; i++) {
    ensure(addMonths(constructionStart, i)).construction -= perMonthConstruction;
  }

  // 3) 销售：自完工起每月去化 condoSalesPerMonth 套，售罄为止；零售于退出日一次性
  const condoUnitRevenue = condoPrice * condoUnitArea;
  let remaining = condoUnits;
  let monthIdx = 0;
  while (remaining > 0) {
    const units = Math.min(condoSalesPerMonth, remaining);
    const d = addMonths(completion, monthIdx);
    const rev = units * condoUnitRevenue;
    const b = ensure(d);
    b.sales += rev;
    b.commission -= salesCommission * rev;
    remaining -= units;
    monthIdx++;
  }
  // 零售一次性于退出日
  {
    const b = ensure(exitDate);
    b.sales += retailRevenue;
    b.commission -= salesCommission * retailRevenue;
  }

  // ---- 排序时间轴 ----
  const sortedKeys = [...buckets.keys()].sort((a, b) => a - b);
  const t0 = depositDate; // 分析起点

  // ---- 债务层 ----
  // 贷款按 60% 为各成本支出配资，至额度用尽；手续费首次提款计入；利息按月计提资本化；销售回款还本付息。
  let loanBalance = 0;
  let drawnTotal = 0;
  let feeCharged = false;
  let interestTotal = 0;

  // 利润总额（用于税）
  const unleveredPretaxProfit = exitProceeds - salesCommissionTotal - totalCost - gstAmount;

  // 先算逐月债务现金流（对股本而言：提款=流入，付息/还本/手续费=流出）
  const debtFlowByKey = new Map<number, number>();
  for (const k of sortedKeys) {
    const b = buckets.get(k)!;
    const d = new Date(k);
    // 月初按当前余额计提利息（资本化进余额）
    if (loanBalance > 0) {
      const interest = (loanBalance * interestRate) / 12;
      interestTotal += interest;
      loanBalance += interest;
    }
    let debtFlow = 0;
    // 成本支出 → 按 LTC 提款（land+construction 为负值）
    const costOutflow = -(b.land + b.construction); // 正数=本月成本
    if (costOutflow > 0 && drawnTotal < loanAmount) {
      let draw = loanLtc * costOutflow;
      if (drawnTotal + draw > loanAmount) draw = loanAmount - drawnTotal;
      drawnTotal += draw;
      loanBalance += draw;
      debtFlow += draw; // 股本流入（贷款分担成本）
      if (!feeCharged && draw > 0) {
        debtFlow -= facilityFee; // 手续费
        feeCharged = true;
      }
    }
    // 销售回款 → 还本付息
    const salesInflow = b.sales + b.commission; // 净销售流入
    if (salesInflow > 0 && loanBalance > 0) {
      const repay = Math.min(loanBalance, salesInflow);
      loanBalance -= repay;
      debtFlow -= repay; // 还款（股本端流出）
    }
    debtFlowByKey.set(k, debtFlow);
  }
  // 退出仍有余额则在退出日清偿
  if (loanBalance > 0) {
    const k = exitDate.getTime();
    debtFlowByKey.set(k, (debtFlowByKey.get(k) ?? 0) - loanBalance);
    loanBalance = 0;
  }

  const facilityFeeActual = feeCharged ? facilityFee : 0;
  const financingCosts = facilityFeeActual + interestTotal;
  const leveredPretaxProfit = unleveredPretaxProfit - financingCosts;
  const totalEquityLevered = totalCost + financingCosts - drawnTotal;

  // ---- 税：作为退出日一次性税后调整（"税后 CF" 终值口径）----
  const taxUnlev = effTaxRate * Math.max(0, unleveredPretaxProfit);
  const taxLev = effTaxRate * Math.max(0, leveredPretaxProfit);
  const exitKey = exitDate.getTime();

  // ---- 组装时间序列 ----
  const unleveredAfterTax: DatedFlow[] = [];
  const leveredEquityAfterTax: DatedFlow[] = [];
  const table: CoreFlows["table"] = [];

  for (const k of sortedKeys) {
    const b = buckets.get(k)!;
    const d = new Date(k);
    const unlevTaxThis = k === exitKey ? taxUnlev : 0;
    const levTaxThis = k === exitKey ? taxLev : 0;

    const unleveredNet = b.land + b.construction + b.sales + b.commission - unlevTaxThis;
    const debtFlow = debtFlowByKey.get(k) ?? 0;
    const leveredNet = b.land + b.construction + b.sales + b.commission + debtFlow - levTaxThis;

    if (Math.abs(unleveredNet) > 1e-9) unleveredAfterTax.push({ date: d, amount: unleveredNet });
    if (Math.abs(leveredNet) > 1e-9) leveredEquityAfterTax.push({ date: d, amount: leveredNet });

    table.push({
      date: d,
      land: b.land,
      construction: b.construction,
      sales: b.sales,
      commission: b.commission,
      debt: debtFlow,
      unleveredNet,
      leveredNet,
    });
  }

  return {
    landAcqTotal,
    constructionBase,
    totalConstruction,
    totalCost,
    exitProceeds,
    salesCommissionTotal,
    gstAmount,
    loanAmount,
    facilityFee: facilityFeeActual,
    interestTotal,
    financingCosts,
    totalEquityLevered,
    effTaxRate,
    unleveredAfterTax,
    leveredEquityAfterTax,
    table,
    unleveredPretaxProfit,
    leveredPretaxProfit,
  };
}

/** 欧式利润瀑布：返还资本 + 分级优先收益 + promote。 */
function europeanWaterfall(
  cf: CoreFlows,
  investorEquity: number,
): { tiers: WaterfallTier[]; investorFlows: DatedFlow[]; developerFlows: DatedFlow[] } {
  const totalEquity = cf.totalEquityLevered;
  const investorShare = totalEquity > 0 ? investorEquity / totalEquity : 0.5;

  // 股本端：负流量=出资，正流量=分配
  const contributions = cf.leveredEquityAfterTax.filter((f) => f.amount < 0);
  const distributions = cf.leveredEquityAfterTax.filter((f) => f.amount > 0);
  const totalDist = distributions.reduce((sum, f) => sum + f.amount, 0);
  const exitDate = distributions.length
    ? distributions[distributions.length - 1].date
    : cf.leveredEquityAfterTax[cf.leveredEquityAfterTax.length - 1].date;

  // 投资人出资（按份额分摊每笔出资，保留日期用于 IRR）
  const investorContribs: DatedFlow[] = contributions.map((f) => ({
    date: f.date,
    amount: f.amount * investorShare,
  }));

  // 投资人达到某 IRR 所需的"退出日名义额"（把出资按该利率复利至退出日）
  const yearsTo = (d: Date) =>
    (exitDate.getTime() - d.getTime()) / 86_400_000 / 365;
  const investorFV = (rate: number): number =>
    investorContribs.reduce(
      (sum, f) => sum + -f.amount * Math.pow(1 + rate, yearsTo(f.date)),
      0,
    );

  const investorEquityNominal = -investorContribs.reduce((s2, f) => s2 + f.amount, 0);
  const developerEquityNominal = totalEquity - investorEquityNominal;

  const tiers: WaterfallTier[] = [];
  let remaining = totalDist;
  let investorTotal = 0;
  let developerTotal = 0;

  // 步骤 1：优先返还两边资本（pro-rata）
  const capReturnInv = Math.min(remaining, investorEquityNominal);
  investorTotal += capReturnInv;
  remaining -= capReturnInv;
  const capReturnDev = Math.min(remaining, developerEquityNominal);
  developerTotal += capReturnDev;
  remaining -= capReturnDev;

  // 步骤 2：分级优先收益 + promote（仅对利润部分）
  // 投资人累计名义收款（含返还资本）需达到 FV(hurdle) 才视为达到该 IRR 门槛。
  let invReceived = investorTotal;
  for (let i = 0; i < MSM_HURDLES.length; i++) {
    const hurdle = MSM_HURDLES[i];
    const promote = MSM_PROMOTES[i];
    const target = investorFV(hurdle);
    const needInv = Math.max(0, target - invReceived);
    let toInvestor = 0;
    let toDeveloper = 0;
    if (remaining > 0 && needInv > 0) {
      // 本档：投资人拿优先收益 needInv，开发商按 promote 比例提成
      // 现金消耗 = needInv（投资人）+ needInv*promote/(1-promote)（开发商提成）
      const devCut = promote < 1 ? (needInv * promote) / (1 - promote) : Infinity;
      const tierCash = needInv + devCut;
      if (tierCash <= remaining) {
        toInvestor = needInv;
        toDeveloper = devCut;
        remaining -= tierCash;
        invReceived += needInv;
      } else {
        const invFrac = Math.max(1e-9, 1 - promote);
        toInvestor = remaining * invFrac;
        toDeveloper = remaining * promote;
        invReceived += toInvestor;
        remaining = 0;
      }
    }
    investorTotal += toInvestor;
    developerTotal += toDeveloper;
    tiers.push({ tier: `Tier ${i + 1}`, hurdle, promote, toInvestor, toDeveloper });
  }
  // 步骤 3：超过最高门槛的残余现金全部归开发商（投资人收益封顶于最高已达门槛）
  if (remaining > 0) {
    const last = tiers[tiers.length - 1];
    last.toDeveloper += remaining;
    developerTotal += remaining;
    remaining = 0;
  }

  const investorFlows: DatedFlow[] = [
    ...investorContribs,
    { date: exitDate, amount: investorTotal },
  ];
  const developerContribs: DatedFlow[] = contributions.map((f) => ({
    date: f.date,
    amount: f.amount * (1 - investorShare),
  }));
  const developerFlows: DatedFlow[] = [
    ...developerContribs,
    { date: exitDate, amount: developerTotal },
  ];

  return { tiers, investorFlows, developerFlows };
}

function sumOut(flows: DatedFlow[]): number {
  return flows.filter((f) => f.amount < 0).reduce((s2, f) => s2 + -f.amount, 0);
}
function sumIn(flows: DatedFlow[]): number {
  return flows.filter((f) => f.amount > 0).reduce((s2, f) => s2 + f.amount, 0);
}

function metricFor(inputs: Inputs, metric: "irr" | "moic", leg: "unlev" | "lev"): number {
  const cf = core(inputs);
  const flows = leg === "lev" ? cf.leveredEquityAfterTax : cf.unleveredAfterTax;
  if (metric === "moic") return sumIn(flows) / Math.max(1, sumOut(flows));
  return safeXirr(flows) ?? 0;
}

function buildSensitivity(base: Inputs): SensitivityGrid[] {
  // 1) 行=建安硬成本，列=公寓单价；指标=杠杆 IRR
  const hardRows = [7_020_000, 7_410_000, 7_800_000, 8_190_000, 8_580_000];
  const priceCols = [36_000, 40_000, 44_000, 48_000];
  const grid1: number[][] = hardRows.map((hc) =>
    priceCols.map((p) =>
      metricFor({ ...base, hard_cost: hc, condo_price_psm: p }, "irr", "lev"),
    ),
  );

  // 2) 行=利率，列=LTV；指标=杠杆 IRR
  const rateRows = [0.09, 0.095, 0.1, 0.105, 0.11];
  const ltvCols = [0.4, 0.45, 0.5, 0.55, 0.6];
  const grid2: number[][] = rateRows.map((r) =>
    ltvCols.map((l) =>
      metricFor({ ...base, interest_rate: r, loan_ltc: l }, "irr", "lev"),
    ),
  );

  return [
    {
      title: "杠杆 IRR：建安硬成本 × 公寓单价",
      rowLabel: "建安硬成本 (AUD)",
      colLabel: "公寓单价 (AUD/m²)",
      rows: hardRows,
      cols: priceCols,
      values: grid1,
      metric: "irr",
      rowFormat: "currency",
      colFormat: "currency",
    },
    {
      title: "杠杆 IRR：利率 × LTV",
      rowLabel: "贷款利率",
      colLabel: "LTV",
      rows: rateRows,
      cols: ltvCols,
      values: grid2,
      metric: "irr",
      rowFormat: "pct",
      colFormat: "pct",
    },
  ];
}

export function computeMsm(inputs: Inputs): ComputeResult {
  const merged: Inputs = { ...MSM_DEFAULTS, ...inputs };
  const cf = core(merged);

  const unleveredIrr = safeXirr(cf.unleveredAfterTax) ?? 0;
  const unleveredMoic = sumIn(cf.unleveredAfterTax) / Math.max(1, sumOut(cf.unleveredAfterTax));
  const leveredIrr = safeXirr(cf.leveredEquityAfterTax) ?? 0;
  const leveredMoic =
    sumIn(cf.leveredEquityAfterTax) / Math.max(1, sumOut(cf.leveredEquityAfterTax));

  const investorEquity = n(merged, "investor_equity");
  const { tiers, investorFlows, developerFlows } = europeanWaterfall(cf, investorEquity);
  const investorIrr = safeXirr(investorFlows) ?? 0;
  const investorMoic = sumIn(investorFlows) / Math.max(1, sumOut(investorFlows));
  const developerIrr = safeXirr(developerFlows) ?? 0;
  const developerMoic = sumIn(developerFlows) / Math.max(1, sumOut(developerFlows));

  const warnings: string[] = [];
  if (s(merged, "applyGST") !== "on") {
    warnings.push(
      "GST 未计提（复刻原模型口径，applyGST=off）。开启后将按销售额计提 GST，口径需财税顾问确认。",
    );
  }
  if (n(merged, "delay_months") > 0) {
    warnings.push(`已按 delay_months=${n(merged, "delay_months")} 个月顺延施工与销售时点。`);
  }
  warnings.push("贷款 LTC 基数为「土地+建安」总成本，非仅建安。");

  // 现金流展示表
  const cashflow = cf.table.map((r) => ({
    date: fmtDate(r.date),
    land: Math.round(r.land),
    construction: Math.round(r.construction),
    sales: Math.round(r.sales + r.commission),
    debt: Math.round(r.debt),
    unlevered: Math.round(r.unleveredNet),
    levered: Math.round(r.leveredNet),
  }));

  return {
    outputs: {
      total_cost: cf.totalCost,
      exit_proceeds: cf.exitProceeds,
      loan_amount: cf.loanAmount,
      total_equity_levered: cf.totalEquityLevered,
      financing_costs: cf.financingCosts,
      unlevered_irr: unleveredIrr,
      unlevered_moic: unleveredMoic,
      levered_irr: leveredIrr,
      levered_moic: leveredMoic,
      investor_irr: investorIrr,
      investor_moic: investorMoic,
      developer_irr: developerIrr,
      developer_moic: developerMoic,
    },
    cashflow,
    cashflowSeries: [
      { key: "land", label: "土地" },
      { key: "construction", label: "建安" },
      { key: "sales", label: "净销售" },
      { key: "debt", label: "债务" },
      { key: "unlevered", label: "无杠杆净额" },
      { key: "levered", label: "杠杆净额" },
    ],
    sensitivity: buildSensitivity(merged),
    waterfall: tiers,
    warnings,
  };
}

// 给回归测试用的纯核心导出
export { core as __coreForTest };
void xirr;
