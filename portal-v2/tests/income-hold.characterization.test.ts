/**
 * income-hold characterization — NOT Excel-verified (ADR-004).
 *
 * 本套件把 income-hold 当前引擎输出**钉住**在一组贴近真实的输入向量上，作为其 0.9.0
 * 激活的“黄金覆盖”下限（spec §13 Inc 1，characterization 成熟度）。它锁定漂移，
 * 但**不**对任何外部真值（Excel）负责——income-hold 无 Excel golden truth。
 * 提升到 1.0.0 需 owner 提供 Excel golden 并另行发布（owner Q5 记录）。
 *
 * 期望值由基线引擎（origin/main @ 8a93e3a）实测生成；覆盖全部 10 个输出。
 */
import { describe, it, expect } from "vitest";
import { computeIncomeHold } from "@/lib/engine/models/income-hold/compute";
import { IH_DEFAULTS } from "@/lib/engine/models/income-hold/defaults";
import type { Inputs } from "@/lib/engine/types";

const VECTORS: Record<string, Inputs> = {
  base_defaults: { ...IH_DEFAULTS },
  fixed_price_exit: { ...IH_DEFAULTS, exit_method: "fixed_price", exit_price: 110_000_000, hold_years: 7 },
  fixed_price_growth: { ...IH_DEFAULTS, exit_method: "fixed_price", exit_price: 0, price_growth: 0.04, occupancy: 0.9 },
  amortizing_loan: { ...IH_DEFAULTS, amortization: "amortizing", loan_ltv: 0.6, interest_rate: 0.07, loan_term_years: 15, hold_years: 10 },
  all_equity_lowyield: { ...IH_DEFAULTS, loan_ltv: 0, facility_fee: 0, rent_psm_month: 60, exit_cap_rate: 0.065, hold_years: 3 },
};

// characterization 期望值（实测钉住）——全部 10 个输出 × 5 个向量。
const EXPECTED: Record<string, Record<string, number>> = {
  base_defaults: {
    noi_y1: 6840000, going_in_yield: 0.0855, net_yield: 0.08047058823529411,
    cash_on_cash: 0.09779735682819383, exit_value: 158588693.36424, unlevered_irr: 0.14148121599727917,
    levered_irr: 0.208224149386958, equity_multiple: 2.399640984476096, acq_total: 85000000, equity_0: 45400000,
  },
  fixed_price_exit: {
    noi_y1: 6840000, going_in_yield: 0.0855, net_yield: 0.08047058823529411,
    cash_on_cash: 0.09779735682819383, exit_value: 110000000, unlevered_irr: 0.07920216854262978,
    levered_irr: 0.10814976912254089, equity_multiple: 1.859638499755231, acq_total: 85000000, equity_0: 45400000,
  },
  fixed_price_growth: {
    noi_y1: 6480000, going_in_yield: 0.081, net_yield: 0.07623529411764705,
    cash_on_cash: 0.08986784140969163, exit_value: 97332232.19200002, unlevered_irr: 0.06876296372512068,
    levered_irr: 0.09035394089417544, equity_multiple: 1.478687921320441, acq_total: 85000000, equity_0: 45400000,
  },
  amortizing_loan: {
    noi_y1: 6840000, going_in_yield: 0.0855, net_yield: 0.08047058823529411,
    cash_on_cash: 0.04188521916626703, exit_value: 183847760.69427595, unlevered_irr: 0.10662501434994749,
    levered_irr: 0.15626211174623308, equity_multiple: 3.8683816280833194, acq_total: 85000000, equity_0: 37480000,
  },
  all_equity_lowyield: {
    noi_y1: 4104000, going_in_yield: 0.0513, net_yield: 0.04828235294117647,
    cash_on_cash: 0.04828235294117647, exit_value: 68993101.66153845, unlevered_irr: -0.03714718627787005,
    levered_irr: -0.03714718627787005, equity_multiple: 0.896184127156561, acq_total: 85000000, equity_0: 85000000,
  },
};

const OUTPUT_KEYS = [
  "noi_y1", "going_in_yield", "net_yield", "cash_on_cash", "exit_value",
  "unlevered_irr", "levered_irr", "equity_multiple", "acq_total", "equity_0",
];

function expectClose(actual: number, expected: number, key: string) {
  if (Math.abs(expected) < 1e-9) {
    expect(Math.abs(actual), key).toBeLessThan(1e-9);
  } else {
    expect(Math.abs((actual - expected) / expected), key).toBeLessThan(1e-9);
  }
}

describe("income-hold characterization — NOT Excel-verified (ADR-004)", () => {
  for (const [name, vec] of Object.entries(VECTORS)) {
    describe(`向量 ${name}`, () => {
      const outputs = computeIncomeHold(vec).outputs;
      const exp = EXPECTED[name];

      it("覆盖全部 10 个输出键", () => {
        expect(Object.keys(outputs).sort()).toEqual([...OUTPUT_KEYS].sort());
      });

      for (const key of OUTPUT_KEYS) {
        it(`${key} 钉住当前引擎输出`, () => {
          expect(outputs[key]).toBeDefined();
          expect(Number.isFinite(outputs[key])).toBe(true);
          expectClose(outputs[key], exp[key], key);
        });
      }
    });
  }
});
