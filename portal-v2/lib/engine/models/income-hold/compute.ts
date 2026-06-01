import { safeXirr, pmt, parseDate, addMonths, fmtDate, type DatedFlow } from "../../finance";
import type { ComputeResult, Inputs, SensitivityGrid } from "../../types";
import { IH_DEFAULTS } from "./defaults";

function n(inputs: Inputs, key: string): number {
  const v = inputs[key] ?? IH_DEFAULTS[key];
  return typeof v === "string" ? parseFloat(v) : (v as number);
}
function s(inputs: Inputs, key: string): string {
  return String(inputs[key] ?? IH_DEFAULTS[key]);
}

interface IHCore {
  acqTotal: number;
  loanAmount: number;
  equity0: number;
  noiByYear: number[]; // 年 1..hold_years
  noiExit: number; // 退出年下一年的 NOI（用于资本化估值）
  exitValue: number;
  netExit: number;
  debtServiceByYear: number[];
  pretaxCfByYear: number[];
  unleveredFlows: DatedFlow[];
  leveredFlows: DatedFlow[];
}

function core(inputs: Inputs): IHCore {
  const leasable = n(inputs, "leasable_area");
  const acqPrice = n(inputs, "acquisition_price");
  const rentPsm = n(inputs, "rent_psm_month");
  const occupancy = n(inputs, "occupancy");
  const rentGrowth = n(inputs, "rent_growth");
  const opexRatio = n(inputs, "opex_ratio");
  const propertyTax = n(inputs, "property_tax");
  const landTax = n(inputs, "land_tax");
  const pmFee = n(inputs, "pm_fee");
  const stamp = n(inputs, "stamp_duty");
  const acqComm = n(inputs, "acq_commission");
  const otherAcq = n(inputs, "other_acq");
  const holdYears = Math.max(1, Math.round(n(inputs, "hold_years")));
  const startDate = parseDate(s(inputs, "start_date"));
  const loanLtv = n(inputs, "loan_ltv");
  const interestRate = n(inputs, "interest_rate");
  const facilityFeePct = n(inputs, "facility_fee");
  const amortization = s(inputs, "amortization");
  const loanTermYears = Math.max(1, Math.round(n(inputs, "loan_term_years")));
  const exitMethod = s(inputs, "exit_method");
  const exitCapRate = n(inputs, "exit_cap_rate");
  const exitPrice = n(inputs, "exit_price");
  const priceGrowth = n(inputs, "price_growth");
  const sellingCosts = n(inputs, "selling_costs");
  const cit = n(inputs, "cit");
  const wht = n(inputs, "withholding_tax");

  const effTaxRate = 1 - (1 - cit) * (1 - wht);

  const grossRentY1 = rentPsm * 12 * leasable;
  const fixedOpex = propertyTax + landTax + pmFee;

  const effRent = (t: number) => grossRentY1 * occupancy * Math.pow(1 + rentGrowth, t - 1);
  const noi = (t: number) => effRent(t) - (opexRatio * effRent(t) + fixedOpex);

  const noiByYear: number[] = [];
  for (let t = 1; t <= holdYears; t++) noiByYear.push(noi(t));
  const noiExit = noi(holdYears + 1);

  const acqTotal = acqPrice * (1 + stamp + acqComm) + otherAcq;
  const loanAmount = acqPrice * loanLtv;
  const facilityFee = facilityFeePct * loanAmount;
  const equity0 = acqTotal - loanAmount + facilityFee;

  // 债务服务
  const debtServiceByYear: number[] = [];
  let loanBalance = loanAmount;
  const annualPmt =
    amortization === "amortizing" ? -pmt(interestRate, loanTermYears, loanAmount) : 0;
  for (let t = 1; t <= holdYears; t++) {
    if (amortization === "amortizing") {
      const interest = loanBalance * interestRate;
      const principal = Math.min(loanBalance, annualPmt - interest);
      loanBalance -= principal;
      debtServiceByYear.push(annualPmt);
    } else {
      debtServiceByYear.push(loanBalance * interestRate);
    }
  }
  const loanBalanceAtExit = amortization === "amortizing" ? loanBalance : loanAmount;

  // 退出估值
  const exitValue =
    exitMethod === "cap_rate"
      ? exitCapRate > 0
        ? noiExit / exitCapRate
        : 0
      : exitPrice > 0
        ? exitPrice
        : acqPrice * Math.pow(1 + priceGrowth, holdYears);
  const netExit = exitValue * (1 - sellingCosts) - loanBalanceAtExit;

  // 现金流序列
  const pretaxCfByYear: number[] = [];
  const unleveredFlows: DatedFlow[] = [{ date: startDate, amount: -acqTotal }];
  const leveredFlows: DatedFlow[] = [{ date: startDate, amount: -equity0 }];

  for (let t = 1; t <= holdYears; t++) {
    const date = addMonths(startDate, t * 12);
    const noiT = noiByYear[t - 1];
    const noiAfterTax = noiT * (1 - effTaxRate);
    const pretaxCf = noiT - debtServiceByYear[t - 1];
    pretaxCfByYear.push(pretaxCf);
    const leveredAfterTax = pretaxCf * (1 - effTaxRate);

    const isLast = t === holdYears;
    const unlevExit = isLast ? exitValue * (1 - sellingCosts) : 0;
    const levExit = isLast ? netExit : 0;
    // 退出收益税：对增值部分按有效税率（简化：对净退出额超过账面的部分）
    const exitGainTax = isLast ? Math.max(0, (exitValue * (1 - sellingCosts) - acqTotal)) * effTaxRate : 0;

    unleveredFlows.push({ date, amount: noiAfterTax + unlevExit - exitGainTax });
    leveredFlows.push({ date, amount: leveredAfterTax + levExit - exitGainTax });
  }

  return {
    acqTotal,
    loanAmount,
    equity0,
    noiByYear,
    noiExit,
    exitValue,
    netExit,
    debtServiceByYear,
    pretaxCfByYear,
    unleveredFlows,
    leveredFlows,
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
  const capRows = [0.045, 0.05, 0.055, 0.06, 0.065];
  const rentCols = [80, 100, 120, 140];
  const grid1 = capRows.map((c) =>
    rentCols.map((rent) => leveredIrr({ ...base, exit_cap_rate: c, rent_psm_month: rent })),
  );

  const ltvRows = [0.4, 0.5, 0.6, 0.65];
  const rateCols = [0.05, 0.06, 0.07, 0.08];
  const grid2 = ltvRows.map((l) =>
    rateCols.map((r) => leveredIrr({ ...base, loan_ltv: l, interest_rate: r })),
  );

  return [
    {
      title: "杠杆 IRR：退出 Cap Rate × 月租金单价",
      rowLabel: "退出 Cap Rate",
      colLabel: "月租金 (元/m²/月)",
      rows: capRows,
      cols: rentCols,
      values: grid1,
      metric: "irr",
      rowFormat: "pct",
      colFormat: "number",
    },
    {
      title: "杠杆 IRR：LTV × 利率",
      rowLabel: "LTV",
      colLabel: "贷款利率",
      rows: ltvRows,
      cols: rateCols,
      values: grid2,
      metric: "irr",
      rowFormat: "pct",
      colFormat: "pct",
    },
  ];
}

export function computeIncomeHold(inputs: Inputs): ComputeResult {
  const merged: Inputs = { ...IH_DEFAULTS, ...inputs };
  const cf = core(merged);

  const goingInYield = cf.noiByYear[0] / n(merged, "acquisition_price");
  const netYield = cf.noiByYear[0] / cf.acqTotal;
  const cashOnCash = cf.pretaxCfByYear[0] / cf.equity0;
  const unleveredIrr = safeXirr(cf.unleveredFlows) ?? 0;
  const levIrr = safeXirr(cf.leveredFlows) ?? 0;
  const equityMultiple = sumIn(cf.leveredFlows) / Math.max(1, sumOut(cf.leveredFlows));

  const holdYears = Math.round(n(merged, "hold_years"));
  const startDate = parseDate(s(merged, "start_date"));

  const cashflow = [
    {
      date: fmtDate(startDate),
      label: "收购",
      noi: 0,
      debt: 0,
      unlevered: Math.round(-cf.acqTotal),
      levered: Math.round(-cf.equity0),
    },
    ...cf.noiByYear.map((noiT, i) => {
      const isLast = i === holdYears - 1;
      return {
        date: fmtDate(addMonths(startDate, (i + 1) * 12)),
        label: `第 ${i + 1} 年${isLast ? "（含退出）" : ""}`,
        noi: Math.round(noiT),
        debt: Math.round(-cf.debtServiceByYear[i]),
        unlevered: Math.round(cf.unleveredFlows[i + 1].amount),
        levered: Math.round(cf.leveredFlows[i + 1].amount),
      };
    }),
  ];

  const warnings: string[] = [];
  if (s(merged, "exit_method") === "cap_rate") {
    warnings.push("退出估值采用资本化率法：退出价 = 退出年 NOI ÷ exit_cap_rate。");
  } else {
    warnings.push("退出估值采用固定价/升值率法。");
  }

  return {
    outputs: {
      noi_y1: cf.noiByYear[0],
      going_in_yield: goingInYield,
      net_yield: netYield,
      cash_on_cash: cashOnCash,
      exit_value: cf.exitValue,
      unlevered_irr: unleveredIrr,
      levered_irr: levIrr,
      equity_multiple: equityMultiple,
      acq_total: cf.acqTotal,
      equity_0: cf.equity0,
    },
    cashflow,
    cashflowSeries: [
      { key: "noi", label: "NOI" },
      { key: "debt", label: "债务服务" },
      { key: "unlevered", label: "无杠杆净额" },
      { key: "levered", label: "杠杆净额" },
    ],
    sensitivity: buildSensitivity(merged),
    waterfall: [],
    warnings,
  };
}
