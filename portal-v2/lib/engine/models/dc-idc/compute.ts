import { safeXirr, parseDate, addMonths, fmtDate, type DatedFlow } from "../../finance";
import type { ComputeResult, Inputs, SensitivityGrid } from "../../types";
import { DC_DEFAULTS } from "./defaults";

function n(inputs: Inputs, key: string): number {
  const v = inputs[key] ?? DC_DEFAULTS[key];
  return typeof v === "string" ? parseFloat(v) : (v as number);
}
function s(inputs: Inputs, key: string): string {
  return String(inputs[key] ?? DC_DEFAULTS[key]);
}

interface DCCore {
  capexTotal: number; // 总投资 万元
  equity: number; // 股本 万元
  loan: number; // 贷款 万元
  occupancyByYear: number[]; // 运营年 1..hold_years 的上架率
  revenueByYear: number[]; // 各运营年收入 万元
  noiByYear: number[]; // 各运营年 NOI/EBITDA 万元
  stableNoi: number; // 稳定期 NOI 万元
  stableRevenue: number; // 稳定期收入 万元
  exitValue: number; // 退出价 万元
  netExit: number; // 退出后归属股本净额 万元（已偿还贷款本金）
  unleveredFlows: DatedFlow[];
  leveredFlows: DatedFlow[];
  fcfeByYear: number[]; // 各运营年杠杆自由现金流（不含退出）万元
  interestAnnual: number; // 年利息 万元
}

function core(inputs: Inputs): DCCore {
  const itLoadMw = n(inputs, "it_load_mw");
  const pue = n(inputs, "pue");
  const buildCostPerMw = n(inputs, "build_cost_per_mw");
  const itCapexPerMw = n(inputs, "it_capex_per_mw");
  const landCost = n(inputs, "land_cost");
  const constructionYears = Math.max(0, Math.round(n(inputs, "construction_years")));
  const holdYears = Math.max(1, Math.round(n(inputs, "hold_years")));
  const rampYears = Math.max(1, Math.round(n(inputs, "ramp_years")));
  const stableOccupancy = n(inputs, "stable_occupancy");
  const rentPerKwMonth = n(inputs, "rent_per_kw_month");
  const electricityPrice = n(inputs, "electricity_price");
  const powerResaleMargin = n(inputs, "power_resale_margin");
  const opexPct = n(inputs, "opex_pct_of_revenue");
  const ltv = n(inputs, "ltv");
  const loanRate = n(inputs, "loan_rate");
  const taxRate = n(inputs, "tax_rate");
  const exitCapRate = n(inputs, "exit_cap_rate");
  const startDate = parseDate(s(inputs, "start_date"));

  // 总 IT 容量（kW）
  const totalItKw = itLoadMw * 1000;

  // 投资（万元）：土地+前期 + (建设+IT)×MW
  const capexTotal = landCost + (buildCostPerMw + itCapexPerMw) * itLoadMw;
  const equity = capexTotal * (1 - ltv);
  const loan = capexTotal * ltv;

  // 上架率爬坡：第 1 个运营年 = stable/ramp，线性增至第 ramp 年达到 stable，之后持平。
  const occupancyByYear: number[] = [];
  for (let t = 1; t <= holdYears; t++) {
    const occ = t >= rampYears ? stableOccupancy : (stableOccupancy / rampYears) * t;
    occupancyByYear.push(occ);
  }

  // 各运营年收入/NOI（万元）
  const revenueByYear: number[] = [];
  const noiByYear: number[] = [];
  for (let t = 1; t <= holdYears; t++) {
    const occ = occupancyByYear[t - 1];
    // 机柜租金收入：总 IT kW × 月租 × 12 × 上架率，/10000 转万元
    const rent = (totalItKw * rentPerKwMonth * 12 * occ) / 10000;
    // 运营商承担电费：IT 负荷 × PUE × 8760h × 电价 × 上架率，/10000 转万元
    const powerCost = (itLoadMw * 1000 * pue * 8760 * electricityPrice * occ) / 10000;
    // 转售电费毛利（运营商加价部分计入收入）
    const powerMargin = powerCost * powerResaleMargin;
    const revenue = rent + powerMargin;
    const opex = revenue * opexPct;
    const noi = revenue - opex; // NOI = EBITDA
    revenueByYear.push(revenue);
    noiByYear.push(noi);
  }

  // 稳定期（最后一个稳定运营年）
  const stableNoi = noiByYear[holdYears - 1];
  const stableRevenue = revenueByYear[holdYears - 1];

  // 退出价 = 稳定期 NOI / cap rate
  const exitValue = exitCapRate > 0 ? stableNoi / exitCapRate : 0;
  // 退出归属股本净额 = 退出价 - 贷款本金（v1 简化：先息后本，本金于退出/再融资时一次性偿还）
  const netExit = exitValue - loan;

  // 年利息（万元）：先息后本，持有期内只付息
  const interestAnnual = loan * loanRate;

  // 现金流时间轴：建设期（t=0..constructionYears-1 投资流出）→ 运营期 holdYears 年
  // 无杠杆：t0 全额投资流出 -capexTotal；运营年 NOI；末年加退出价。
  // 杠杆：t0 股本流出 -equity；运营年 FCFE = EBITDA - 利息 - 税；末年加 netExit。
  const unleveredFlows: DatedFlow[] = [{ date: startDate, amount: -capexTotal }];
  const leveredFlows: DatedFlow[] = [{ date: startDate, amount: -equity }];
  const fcfeByYear: number[] = [];

  // 建设期：投资全部计入 t0（简化），运营年从 constructionYears 末开始记账。
  const opStartMonths = constructionYears * 12;

  for (let t = 1; t <= holdYears; t++) {
    const date = addMonths(startDate, opStartMonths + t * 12);
    const noiT = noiByYear[t - 1];
    const tax = Math.max(0, (noiT - interestAnnual) * taxRate);
    const fcfe = noiT - interestAnnual - tax;
    fcfeByYear.push(fcfe);

    const isLast = t === holdYears;
    unleveredFlows.push({ date, amount: noiT + (isLast ? exitValue : 0) });
    leveredFlows.push({ date, amount: fcfe + (isLast ? netExit : 0) });
  }

  return {
    capexTotal,
    equity,
    loan,
    occupancyByYear,
    revenueByYear,
    noiByYear,
    stableNoi,
    stableRevenue,
    exitValue,
    netExit,
    unleveredFlows,
    leveredFlows,
    fcfeByYear,
    interestAnnual,
  };
}

function sumIn(f: DatedFlow[]) {
  return f.filter((x) => x.amount > 0).reduce((s2, x) => s2 + x.amount, 0);
}
function sumOut(f: DatedFlow[]) {
  return f.filter((x) => x.amount < 0).reduce((s2, x) => s2 + -x.amount, 0);
}

function leveredIrr(inputs: Inputs): number {
  return safeXirr(core(inputs).leveredFlows) ?? 0;
}

function buildSensitivity(base: Inputs): SensitivityGrid[] {
  const rentRows = [700, 800, 900, 1000, 1100];
  const occCols = [0.8, 0.85, 0.9, 0.95];
  const grid1 = rentRows.map((rent) =>
    occCols.map((occ) => leveredIrr({ ...base, rent_per_kw_month: rent, stable_occupancy: occ })),
  );

  const capRows = [0.06, 0.07, 0.08, 0.09, 0.1];
  const ltvCols = [0.4, 0.5, 0.6, 0.65];
  const grid2 = capRows.map((c) =>
    ltvCols.map((l) => leveredIrr({ ...base, exit_cap_rate: c, ltv: l })),
  );

  return [
    {
      title: "杠杆 IRR：机柜租金 × 稳定上架率",
      rowLabel: "租金 (元/kW/月)",
      colLabel: "稳定上架率",
      rows: rentRows,
      cols: occCols,
      values: grid1,
      metric: "irr",
      rowFormat: "number",
      colFormat: "pct",
    },
    {
      title: "杠杆 IRR：退出 Cap Rate × LTV",
      rowLabel: "退出 Cap Rate",
      colLabel: "LTV",
      rows: capRows,
      cols: ltvCols,
      values: grid2,
      metric: "irr",
      rowFormat: "pct",
      colFormat: "pct",
    },
  ];
}

export function computeDcIdc(inputs: Inputs): ComputeResult {
  const merged: Inputs = { ...DC_DEFAULTS, ...inputs };
  const cf = core(merged);

  const constructionYears = Math.max(0, Math.round(n(merged, "construction_years")));
  const holdYears = Math.max(1, Math.round(n(merged, "hold_years")));
  const startDate = parseDate(s(merged, "start_date"));

  const unleveredIrr = safeXirr(cf.unleveredFlows) ?? 0;
  const levIrr = safeXirr(cf.leveredFlows) ?? 0;
  const moicLevered = sumIn(cf.leveredFlows) / Math.max(1, sumOut(cf.leveredFlows));
  const ebitdaMargin = cf.stableRevenue > 0 ? cf.stableNoi / cf.stableRevenue : 0;
  const yocStable = cf.capexTotal > 0 ? cf.stableNoi / cf.capexTotal : 0;

  // 回本年限（杠杆，按累计 FCFE 覆盖股本的年份，含小数线性插值）
  let cumulative = 0;
  let paybackYears = 0;
  let recovered = false;
  for (let i = 0; i < cf.fcfeByYear.length; i++) {
    const flow = cf.fcfeByYear[i];
    if (cumulative + flow >= cf.equity) {
      const need = cf.equity - cumulative;
      paybackYears = constructionYears + i + (flow > 0 ? need / flow : 0);
      recovered = true;
      break;
    }
    cumulative += flow;
  }
  if (!recovered) paybackYears = constructionYears + holdYears;

  const opStartMonths = constructionYears * 12;

  // 现金流表：t0 投资 + 各运营年。长度 = construction_years + hold_years。
  const cashflow = [
    {
      date: fmtDate(startDate),
      label: constructionYears > 0 ? `建设期（投资）` : "投资",
      revenue: 0,
      noi: 0,
      unlevered: Math.round(-cf.capexTotal),
      levered: Math.round(-cf.equity),
    },
  ];
  // 额外建设年（若 construction_years > 1）：占位行，使表长 = construction_years + hold_years
  for (let c = 1; c < constructionYears; c++) {
    cashflow.push({
      date: fmtDate(addMonths(startDate, c * 12)),
      label: `建设期 第 ${c + 1} 年`,
      revenue: 0,
      noi: 0,
      unlevered: 0,
      levered: 0,
    });
  }
  for (let i = 0; i < holdYears; i++) {
    const isLast = i === holdYears - 1;
    cashflow.push({
      date: fmtDate(addMonths(startDate, opStartMonths + (i + 1) * 12)),
      label: `运营第 ${i + 1} 年${isLast ? "（含退出）" : ""}`,
      revenue: Math.round(cf.revenueByYear[i]),
      noi: Math.round(cf.noiByYear[i]),
      unlevered: Math.round(cf.unleveredFlows[i + 1].amount),
      levered: Math.round(cf.leveredFlows[i + 1].amount),
    });
  }

  const warnings: string[] = [
    "债务采用先息后本（interest-only）简化：持有期内仅付息，贷款本金于退出/再融资时一次性偿还。",
    "建设期投资在 t0 一次性流出（简化，未按建设进度分摊）。",
    "退出估值采用资本化率法：退出价 = 稳定期 NOI ÷ exit_cap_rate。",
  ];

  return {
    outputs: {
      capex_total: cf.capexTotal,
      equity: cf.equity,
      loan: cf.loan,
      stable_occupancy: n(merged, "stable_occupancy"),
      stable_noi: cf.stableNoi,
      ebitda_margin: ebitdaMargin,
      unlevered_irr: unleveredIrr,
      levered_irr: levIrr,
      moic: moicLevered,
      yoc_stable: yocStable,
      payback_years: paybackYears,
      exit_value: cf.exitValue,
    },
    cashflow,
    cashflowSeries: [
      { key: "revenue", label: "收入" },
      { key: "noi", label: "NOI/EBITDA" },
      { key: "unlevered", label: "无杠杆净额" },
      { key: "levered", label: "杠杆净额" },
    ],
    sensitivity: buildSensitivity(merged),
    waterfall: [],
    warnings,
  };
}
