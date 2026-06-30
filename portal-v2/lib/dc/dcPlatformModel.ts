// 数据中心平台 · 分期开发投资模型 — deterministic parametric DC-platform underwriting engine.
// Offline, no deps. Calibrated to the "Project Sakura" (Japan, 2-phase) reference workbook.
// Per phase: IT load (MW) → fit-out capex → lease-up ramp → colocation revenue → opex/rent →
// EBITDA → debt → exit (EV/EBITDA) → consolidate → unlevered/levered IRR·MoIC, stabilized YoC.
// Usage: node dc-model.mjs [--in assumptions.json] [--preset japan]   (default: japan/Sakura)
//        node dc-model.mjs --help

// ---- Region presets (calibrated to the Data Center Models workbooks) ----
// `calibrated: true` ⇒ the stabilized block reproduces the workbook headline. Others are documented
// headline presets (assumptions captured; returns NOT calibrated to golden — see `note`).


export interface DcPhase { name: string; itLoadMW: number; devCapex: number; leaseDeposit?: number; vat?: number; networkCost?: number; txnCost?: number; opexPctRev?: number; commissionPctRev?: number; manpowerPctRev?: number; rentPerYear?: number; stabRevenue?: number; stabEbitda?: number; constructMonths: number; startMonth: number; }
export interface DcInput { preset?: string; currency?: string; unit?: string; pricePerKwMonth?: number; priceGrowthPa?: number; utilization?: number; rampMonths?: number; holdYearsAfterStab?: number; exitEvEbitda?: number; costInflationPa?: number; ltvOnCapex?: number; interestRate?: number; upfrontFeePct?: number; commitmentFeePct?: number; shortTermEquityPct?: number; phases?: DcPhase[]; }

// Project Sakura (Japan, 2-phase lease/fit-out) — the golden reference.
export const PRESET_JAPAN = {
  region: "Japan", label: "Project Sakura · 2-phase lease/fit-out", calibrated: true,
  note: "Lease/fit-out operator (pays rent; EBITDA after rent). Stabilized block + S&U exact; returns model-method.",
  currency: "USD", unit: "$'m",
  pricePerKwMonth: 160, priceGrowthPa: 0.005, utilization: 1.0,
  rampMonths: 30, holdYearsAfterStab: 3, exitEvEbitda: 12,
  costInflationPa: 0.005,
  ltvOnCapex: 0.5776, interestRate: 0.02, upfrontFeePct: 0.01, commitmentFeePct: 0.005,
  shortTermEquityPct: 0.0516,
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

// Australia (5-building build-and-own, power pass-through). Total 240 MW, capex $3632.3m,
// rev $330.5m, EBITDA $253.3m (margin 76.6%), YoC 7.63%, exit 15x. Workbook returns: Unlev/Lev
// IRR 9.5%/10.2%, MoIC 1.30/1.61.
export const PRESET_AUSTRALIA = {
  region: "Australia", label: "5-building build-and-own", calibrated: true,
  note: "Build-and-own (no rent; power pass-through). Stabilized block reproduces workbook totals.",
  currency: "USD", unit: "$'m", pricePerKwMonth: 100, priceGrowthPa: 0.02, utilization: 1.0,
  rampMonths: 24, holdYearsAfterStab: 3, exitEvEbitda: 15, ltvOnCapex: 0.5, interestRate: 0.05,
  shortTermEquityPct: 0.085,
  phases: [0, 1, 2, 3, 4].map((i) => ({
    name: `Building ${i + 1}`, itLoadMW: 48, devCapex: 579.72, vat: 57.97, networkCost: 88.77,
    rentPerYear: 0, stabRevenue: [61.8353, 62.9161, 64.0078, 65.1225, 66.2566][i],
    stabEbitda: [47.9131, 48.6758, 49.3486, 49.6779, 49.9742][i], constructMonths: 18, startMonth: i * 6,
  })),
};

// Shanghai NJ (single build-and-own, CN, US$). 41.07 MW, capex $216.9m, rev $31.6m, EBITDA $25.9m
// (margin 82%), YoC 13.3%, exit 12.5x. Workbook returns: Unlev/Lev IRR 18.0%/23.8%, MoIC 1.95/3.15.
export const PRESET_SHANGHAI_NJ = {
  region: "Shanghai (NJ)", label: "single build-and-own (CN)", calibrated: true,
  note: "Build-and-own, China. Stabilized block reproduces workbook totals; YoC base differs slightly.",
  currency: "USD", unit: "$'m", pricePerKwMonth: 74.12, priceGrowthPa: 0.0, utilization: 1.0,
  rampMonths: 24, holdYearsAfterStab: 3, exitEvEbitda: 12.5, ltvOnCapex: 0.5615, interestRate: 0.07,
  shortTermEquityPct: 0.133,
  phases: [{ name: "NJ DC", itLoadMW: 41.072, devCapex: 216.903, vat: 0, rentPerYear: 0,
    stabRevenue: 31.6024, stabEbitda: 25.9259, constructMonths: 18, startMonth: 0 }],
};

// SEA platform (6 OpCos: TH1/TH2/PH1/PH2/VN1/VN2). 276 MW max, total cost $2299m, exit equity
// $2200m, platform YoC 10.9%, Project IRR 12.5%. Headline preset (per-asset capex/MW ~US$8.3m).
export const PRESET_SEA = {
  region: "SEA", label: "6-asset platform (TH/PH/VN)", calibrated: false,
  note: "Platform multi-asset consolidation; per-asset capex/MW≈$8.3m, YoC 10.9%, Project IRR 12.5% (workbook). Headline — returns not golden-calibrated.",
  currency: "USD", unit: "$'m", pricePerKwMonth: 130, priceGrowthPa: 0.01, utilization: 1.0,
  rampMonths: 30, holdYearsAfterStab: 4, exitEvEbitda: 18, ltvOnCapex: 0.55, interestRate: 0.06,
  shortTermEquityPct: 0.1,
  phases: ([["TH1", 52], ["TH2", 100], ["PH1", 46], ["PH2", 23], ["VN1", 19], ["VN2", 36]] as [string, number][]).map(
    ([name, mw], i) => ({ name, itLoadMW: mw, devCapex: mw * 8.3, vat: 0, rentPerYear: 0,
      stabRevenue: mw * 8.3 * 0.155, stabEbitda: mw * 8.3 * 0.109, constructMonths: 18, startMonth: i * 6 })),
};

// Korea (.xlsm bridge-loan/acquisition, KRW). Net IRR ~22.2%, exit cap 5.5%, AWS rent 185k KRW/kW/mo.
// Headline only — KRW, construction-heavy, no clean stabilized export.
export const PRESET_KOREA = {
  region: "Korea", label: "bridge-loan acquisition (KRW)", calibrated: false,
  note: "KRW bridge-loan/acquisition model; Net IRR ~22.2%, exit cap 5.5%, AWS rent 185k KRW/kW/mo. Headline placeholder — not calibrated; see workbook for the live model.",
  currency: "KRW(bn)", unit: "₩bn", pricePerKwMonth: 0.185, priceGrowthPa: 0.0, utilization: 1.0,
  rampMonths: 24, holdYearsAfterStab: 3, exitEvEbitda: 18, ltvOnCapex: 0.6, interestRate: 0.07,
  shortTermEquityPct: 0.05,
  phases: [{ name: "Korea DC", itLoadMW: 40, devCapex: 950, vat: 0, rentPerYear: 0,
    stabRevenue: 130, stabEbitda: 78, constructMonths: 24, startMonth: 0 }],
};

// Shanghai FX (monthly model). 120 MW (kva), exit cap 8%, exit year 6. Headline only.
export const PRESET_SHANGHAI_FX = {
  region: "Shanghai (FX)", label: "120MW monthly model (CN)", calibrated: false,
  note: "Monthly model; 120 MW, exit cap 8%, exit year 6. Headline placeholder — not golden-calibrated.",
  currency: "USD", unit: "$'m", pricePerKwMonth: 90, priceGrowthPa: 0.01, utilization: 1.0,
  rampMonths: 30, holdYearsAfterStab: 3, exitEvEbitda: 12.5, ltvOnCapex: 0.55, interestRate: 0.06,
  shortTermEquityPct: 0.08,
  phases: [{ name: "FX DC", itLoadMW: 120, devCapex: 900, vat: 90, rentPerYear: 0,
    stabRevenue: 160, stabEbitda: 95, constructMonths: 24, startMonth: 0 }],
};

// Generic 3-phase (floors-sold sensitivity model; workbook has broken #REF! links). Indicative only.
export const PRESET_GENERIC3 = {
  region: "Generic", label: "3-phase floors-sold (indicative)", calibrated: false,
  note: "Floors-sold sensitivity model; source workbook has #REF! errors. Indicative placeholder only.",
  currency: "USD", unit: "$'m", pricePerKwMonth: 150, priceGrowthPa: 0.005, utilization: 1.0,
  rampMonths: 24, holdYearsAfterStab: 3, exitEvEbitda: 14, ltvOnCapex: 0.55, interestRate: 0.04,
  shortTermEquityPct: 0.07,
  phases: [0, 1, 2].map((i) => ({ name: `Phase ${i + 1}`, itLoadMW: 21.3, devCapex: 130, vat: 13,
    rentPerYear: 0, stabRevenue: 41.6, stabEbitda: 21, constructMonths: 18, startMonth: i * 8 })),
};

export const PRESETS = {
  japan: PRESET_JAPAN, australia: PRESET_AUSTRALIA, "shanghai-nj": PRESET_SHANGHAI_NJ,
  sea: PRESET_SEA, korea: PRESET_KOREA, "shanghai-fx": PRESET_SHANGHAI_FX, generic3: PRESET_GENERIC3,
};
export function listPresets() {
  return Object.entries(PRESETS).map(([key, p]) => ({ key, region: p.region, label: p.label, calibrated: !!p.calibrated, note: p.note }));
}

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
  const base: any = input.preset && (PRESETS as any)[input.preset] ? (PRESETS as any)[input.preset] : PRESET_JAPAN;
  const cfg = { ...base, ...input };
  const phases = ((input.phases || base.phases) as any[]).map((p: any) => computePhase(p, cfg));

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
    preset: { key: input.preset || "japan", region: base.region, label: base.label, calibrated: !!base.calibrated, note: base.note, currency: base.currency, unit: base.unit },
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

