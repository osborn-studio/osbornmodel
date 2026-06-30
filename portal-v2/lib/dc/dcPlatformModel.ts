// 数据中心平台 · 分期开发投资模型 — deterministic parametric DC-platform underwriting engine.
// Offline, no deps. Calibrated to the "Project Sakura" (Japan, 2-phase) reference workbook.
// Per phase: IT load (MW) → fit-out capex → lease-up ramp → colocation revenue → opex/rent →
// EBITDA → debt → exit (EV/EBITDA) → consolidate → unlevered/levered IRR·MoIC, stabilized YoC.
// Usage: node dc-model.mjs [--in assumptions.json] [--preset japan]   (default: japan/Sakura)
//        node dc-model.mjs --help

// ---- Project Sakura (Japan) reference assumptions ----

export interface DcPhase { name: string; itLoadMW: number; devCapex: number; leaseDeposit?: number; vat?: number; networkCost?: number; txnCost?: number; opexPctRev?: number; commissionPctRev?: number; manpowerPctRev?: number; rentPerYear?: number; stabRevenue?: number; stabEbitda?: number; constructMonths: number; startMonth: number; }
export interface DcInput { currency?: string; unit?: string; pricePerKwMonth?: number; priceGrowthPa?: number; utilization?: number; rampMonths?: number; holdYearsAfterStab?: number; exitEvEbitda?: number; costInflationPa?: number; ltvOnCapex?: number; interestRate?: number; upfrontFeePct?: number; commitmentFeePct?: number; shortTermEquityPct?: number; phases?: DcPhase[]; }

export const PRESET_JAPAN = {
  currency: "USD", unit: "$'m",
  pricePerKwMonth: 160, priceGrowthPa: 0.005, utilization: 1.0,
  rampMonths: 30, holdYearsAfterStab: 3, exitEvEbitda: 12,
  costInflationPa: 0.005,
  ltvOnCapex: 0.5776, interestRate: 0.02, upfrontFeePct: 0.01, commitmentFeePct: 0.005,
  shortTermEquityPct: 0.0516,                       // pref/short equity as % of total capex (45.84/888.04)
  phases: [
    { name: "Phase 1", itLoadMW: 48.8, devCapex: 386.6392, leaseDeposit: 14.9335, vat: 38.6639,
      networkCost: 16.939, txnCost: 1.3, opexPctRev: 0.4974, commissionPctRev: 0.0167,
      manpowerPctRev: 0.12, rentPerYear: 14.8296, stabRevenue: 96.2668, stabEbitda: 48.3796,
      constructMonths: 18, startMonth: 0 },
    { name: "Phase 2", itLoadMW: 48.8, devCapex: 390.5152, leaseDeposit: 0, vat: 39.0515,
      networkCost: 0, txnCost: 0, opexPctRev: 0.5084, commissionPctRev: 0.0167,
      manpowerPctRev: 0.12, rentPerYear: 15.7233, stabRevenue: 97.2357, stabEbitda: 47.8046,
      constructMonths: 18, startMonth: 12 },
  ],
};

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

// IRR on an array of {t (years), cf} via Newton + bisection fallback.
function xirr(flows: {t:number;cf:number}[]): number | null {
  const npv = (rate: number) => flows.reduce((s, f) => s + f.cf / Math.pow(1 + rate, f.t), 0);
  let lo = -0.95, hi = 5;
  if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2, v = npv(mid);
    if (Math.abs(v) < 1e-7) return mid;
    if (npv(lo) * v < 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

function computePhase(p: any, cfg: any): any {
  const capex = p.devCapex + (p.leaseDeposit || 0) + (p.vat || 0) + (p.networkCost || 0) + (p.txnCost || 0);
  const capexExclVat = capex - (p.vat || 0);
  // Stabilized revenue: use workbook value if given, else MW×1000×price×12×util grown over ramp.
  const ramped = cfg.pricePerKwMonth * Math.pow(1 + cfg.priceGrowthPa, cfg.rampMonths / 12);
  const revComputed = p.itLoadMW * 1000 * ramped * 12 * cfg.utilization / 1e6;
  const stabRevenue = p.stabRevenue ?? revComputed;
  const stabEbitda = p.stabEbitda ?? stabRevenue * (1 - p.opexPctRev - p.commissionPctRev - p.manpowerPctRev) - (p.rentPerYear || 0);
  const ebitdaMargin = stabEbitda / stabRevenue;
  const debt = capex * cfg.ltvOnCapex;
  const exitEv = stabEbitda * cfg.exitEvEbitda;
  const yoc = stabEbitda / capexExclVat;
  // timeline (months): construction over constructMonths from startMonth, RFS then ramp, then hold, then exit
  const rfs = p.startMonth + p.constructMonths;
  const stabMonth = rfs + cfg.rampMonths;
  const exitMonth = stabMonth + cfg.holdYearsAfterStab * 12;
  return { name: p.name, itLoadMW: p.itLoadMW, capex, capexExclVat, stabRevenue, stabEbitda,
    ebitdaMargin, rent: p.rentPerYear || 0, debt, exitEv, yoc, startMonth: p.startMonth,
    constructMonths: p.constructMonths, rfs, stabMonth, exitMonth };
}

export function computeModel(input: DcInput = {}): any {
  const cfg = { ...PRESET_JAPAN, ...input };
  const phases = (input.phases || PRESET_JAPAN.phases).map((p) => computePhase(p, cfg));

  const totalMW = phases.reduce((s, p) => s + p.itLoadMW, 0);
  const totalCapex = phases.reduce((s, p) => s + p.capex, 0);
  const totalCapexExclVat = phases.reduce((s, p) => s + p.capexExclVat, 0);
  const stabRevenue = phases.reduce((s, p) => s + p.stabRevenue, 0);
  const stabEbitda = phases.reduce((s, p) => s + p.stabEbitda, 0);
  const stabRent = phases.reduce((s, p) => s + p.rent, 0);
  const totalDebt = phases.reduce((s, p) => s + p.debt, 0);
  const shortTermEquity = totalCapex * cfg.shortTermEquityPct;
  const equity = totalCapex - totalDebt - shortTermEquity;
  const exitEv = phases.reduce((s, p) => s + p.exitEv, 0);
  const ebitdaMargin = stabEbitda / stabRevenue;
  const yoc = stabEbitda / totalCapexExclVat;

  // Annual unlevered & levered cash flows on a months→years grid.
  const horizon = Math.max(...phases.map((p) => p.exitMonth)) + 1;
  const years = Math.ceil(horizon / 12);
  const uCF = Array(years + 1).fill(0);
  const lCF = Array(years + 1).fill(0);
  const yOf = (m: number) => Math.floor(m / 12);
  for (const p of phases) {
    // capex spread evenly across construction months → annual buckets
    for (let m = p.startMonth; m < p.startMonth + p.constructMonths; m++) {
      const c = p.capex / p.constructMonths;
      uCF[yOf(m)] -= c; lCF[yOf(m)] -= c * (1 - cfg.ltvOnCapex); // levered: equity funds (1-LTV)
    }
    // operations: revenue ramps RFS→stab linearly, EBITDA proportional; full from stab to exit
    for (let m = p.rfs; m < p.exitMonth; m++) {
      const ramp = m < p.stabMonth ? (m - p.rfs + 1) / (p.stabMonth - p.rfs) : 1;
      const ann = (p.stabEbitda / 12) * ramp;
      uCF[yOf(m)] += ann;
      lCF[yOf(m)] += ann - (p.debt * cfg.interestRate) / 12; // levered: less interest (interest-only)
    }
    // exit at exitMonth: unlevered gets EV; levered gets EV − debt repayment
    uCF[yOf(p.exitMonth)] += p.exitEv;
    lCF[yOf(p.exitMonth)] += p.exitEv - p.debt;
  }
  const uFlows = uCF.map((cf, t) => ({ t: t + 0.5, cf })).filter((f) => f.cf !== 0);
  const lFlows = lCF.map((cf, t) => ({ t: t + 0.5, cf })).filter((f) => f.cf !== 0);
  const moic = (cf: number[]): number | null => { let pos = 0, neg = 0; cf.forEach((x) => (x > 0 ? (pos += x) : (neg -= x))); return neg ? pos / neg : null; };

  return {
    inputsEcho: { totalMW, exitEvEbitda: cfg.exitEvEbitda, ltvOnCapex: cfg.ltvOnCapex, interestRate: cfg.interestRate },
    stabilized: {
      totalMW: r4(totalMW), totalCapex: r4(totalCapex), totalCapexExclVat: r4(totalCapexExclVat),
      stabRevenue: r4(stabRevenue), stabEbitda: r4(stabEbitda), ebitdaMargin: r4(ebitdaMargin),
      stabRent: r4(stabRent), yoc: r4(yoc), exitEv: r4(exitEv),
    },
    sourcesUses: { equity: r4(equity), shortTermEquity: r4(shortTermEquity), debt: r4(totalDebt), total: r4(totalCapex) },
    returns: {
      unleveredIrr: r4(xirr(uFlows) ?? NaN), leveredIrr: r4(xirr(lFlows) ?? NaN),
      unleveredMoic: r4(moic(uCF) ?? NaN), leveredMoic: r4(moic(lCF) ?? NaN),
    },
    phases: phases.map((p) => ({ name: p.name, itLoadMW: p.itLoadMW, capex: r4(p.capex),
      stabRevenue: r4(p.stabRevenue), stabEbitda: r4(p.stabEbitda), ebitdaMargin: r4(p.ebitdaMargin),
      yoc: r4(p.yoc), debt: r4(p.debt), exitEv: r4(p.exitEv) })),
    annualCashflows: { unlevered: uCF.map(r4), levered: lCF.map(r4) },
  };
}

