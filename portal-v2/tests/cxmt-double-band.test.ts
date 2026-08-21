/**
 * WP-25：equity.cxmt-double-band 引擎聚焦测试（规格 §8.5 最低测试集 + 随机性质用例
 * + 独立评审回归不变量：路径本地折现、跨运行不可变、同步契约、类型严格校验）。
 *
 * 黄金期望值来自 tests/fixtures/cxmt-double-band.golden.json —— WP-24 characterization
 * canonical fixture 的逐字副本（源 workbook sha256 记录在 fixture.source），
 * 绝对容差 1e-6。随机用例使用固定种子的 mulberry32，可离线复现。
 * 主入口 computeCxmtDoubleBand 是同步的：所有用例直接同步调用。
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  computeCxmtDoubleBand,
  cxmtComputeAssignable,
  CXMT_CANONICAL_PERIODS,
  CXMT_DEFAULT_INPUTS,
  CXMT_FORBIDDEN_STALE_ANCHORS,
  CxmtInputError,
  sha256HexSync,
  type CxmtInputs,
} from "@/lib/engine/models/cxmt-double-band";
import { canonicalize } from "@/lib/engine/canonical";
import type { Inputs } from "@/lib/engine/types";

/** fixture 保留 characterization 原始形态（shared.wacc/g），与运行时契约不同型，宽类型读取。 */
const FIXTURE = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "cxmt-double-band.golden.json"), "utf8"),
) as {
  normalized_inputs: Record<string, unknown> & {
    shared: Record<string, unknown>;
    cycle: Record<string, unknown>;
    paradigm: Record<string, unknown>;
  };
  expected_outputs: {
    cycle: Record<string, number>;
    paradigm: Record<string, number> & { netIncome: number[]; fcff: number[] };
    band: { lower: number; upper: number; rule: string };
  };
  tolerance: { absolute: number };
  forbidden_stale_anchors: number[];
};

const TOL = 1e-6;

const clone = (v: unknown) => JSON.parse(JSON.stringify(v)) as CxmtInputs;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** fail-closed 断言：同步调用 + instanceof 收窄（不做任何 .catch 类型伪装）。 */
function expectReject(inputs: unknown, code?: string): CxmtInputError {
  let caught: unknown;
  try {
    computeCxmtDoubleBand(inputs);
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(CxmtInputError);
  const err = caught as CxmtInputError;
  if (code !== undefined) {
    expect(err.errors.some((v) => v.code === code)).toBe(true);
  }
  return err;
}

describe("CX-G-001 黄金默认输入（绝对容差 1e-6）", () => {
  it("默认输入 = fixture normalized_inputs 的路径本地折现归一化（shared.wacc/g 逐位复制进两条路径）", () => {
    const fixtureSharedWacc = FIXTURE.normalized_inputs.shared.wacc;
    const fixtureSharedG = FIXTURE.normalized_inputs.shared.g;
    expect(fixtureSharedWacc).toBe(0.167512);
    expect(fixtureSharedG).toBe(0.025);
    const normalized = clone(FIXTURE.normalized_inputs) as unknown as {
      shared: Record<string, unknown>;
      cycle: Record<string, unknown>;
      paradigm: Record<string, unknown>;
    };
    delete normalized.shared.wacc;
    delete normalized.shared.g;
    (normalized.cycle as unknown as Record<string, unknown>).wacc = fixtureSharedWacc;
    (normalized.cycle as unknown as Record<string, unknown>).g = fixtureSharedG;
    (normalized.paradigm as unknown as Record<string, unknown>).wacc = fixtureSharedWacc;
    (normalized.paradigm as unknown as Record<string, unknown>).g = fixtureSharedG;
    expect(CXMT_DEFAULT_INPUTS).toEqual(normalized);
  });

  it("默认期间标签与 canonical FY2026E..FY2035E 逐项全等（身份绑定）", () => {
    expect(CXMT_DEFAULT_INPUTS.periods).toEqual([...CXMT_CANONICAL_PERIODS]);
  });

  it("cycle 路径全部桥值命中黄金值", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const exp = FIXTURE.expected_outputs.cycle;
    expect(Math.abs(r.cycle.sumPvFcff - exp.sumPvFcff)).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.cycle.terminalValue - exp.terminalValue)).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.cycle.pvTerminal - exp.pvTerminal)).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.cycle.enterpriseValue - exp.enterpriseValue)).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.cycle.equityValue - exp.equityValue)).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.cycle.perShare - exp.perShare)).toBeLessThanOrEqual(TOL);
    // 任务书锚点（独立于 fixture 的第二重钉住）
    expect(r.cycle.perShare).toBeCloseTo(18.8925200630516, 6);
    expect(r.cycle.sumPvFcff).toBeCloseTo(10105.052302732, 6);
    expect(r.cycle.terminalValue).toBeCloseTo(16353.0527569744, 6);
    expect(r.cycle.pvTerminal).toBeCloseTo(3475.24404063757, 6);
    expect(r.cycle.enterpriseValue).toBeCloseTo(13580.2963433696, 6);
    expect(r.cycle.equityValue).toBeCloseTo(12635.5063433696, 6);
  });

  it("paradigm 路径全部桥值命中黄金值", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const exp = FIXTURE.expected_outputs.paradigm;
    expect(Math.abs(r.paradigm.sumPvFcff - exp.sumPvFcff)).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.paradigm.terminalAdjustment - exp.terminalAdjustment)).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.paradigm.terminalValue - exp.terminalValue)).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.paradigm.pvTerminal - exp.pvTerminal)).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.paradigm.enterpriseValue - exp.enterpriseValue)).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.paradigm.equityValue - exp.equityValue)).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.paradigm.perShare - exp.perShare)).toBeLessThanOrEqual(TOL);
    r.paradigm.netIncome.forEach((v, i) => expect(Math.abs(v - exp.netIncome[i])).toBeLessThanOrEqual(TOL));
    r.paradigm.fcff.forEach((v, i) => expect(Math.abs(v - exp.fcff[i])).toBeLessThanOrEqual(TOL));
    expect(r.paradigm.perShare).toBeCloseTo(24.2112032700109, 6);
    expect(r.paradigm.terminalAdjustment).toBeCloseTo(-672.04101264591, 6);
  });

  it("confirmed band = [18.8925…, 24.2112…]，规则 ordered-envelope-v1", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(r.confirmedBand.rule).toBe("ordered-envelope-v1");
    expect(r.confirmedBand.lower).toBeCloseTo(18.8925200630516, 6);
    expect(r.confirmedBand.upper).toBeCloseTo(24.2112032700109, 6);
    expect(r.confirmedBand.lower).toBeLessThanOrEqual(Math.min(r.cycle.perShare, r.paradigm.perShare));
    expect(r.confirmedBand.upper).toBeGreaterThanOrEqual(Math.max(r.cycle.perShare, r.paradigm.perShare));
  });

  it("陈旧锚点 16.3/24.01/33.16 永不出现在带端点（0.01 邻域）", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    for (const anchor of CXMT_FORBIDDEN_STALE_ANCHORS) {
      for (const endpoint of [r.confirmedBand.lower, r.confirmedBand.upper]) {
        expect(Math.abs(endpoint - anchor)).toBeGreaterThan(0.01);
      }
    }
  });
});

describe("CX-E-001 生效输入完整回显", () => {
  it("cycle.inputs 完整：fcff/terminalNormalizedFcff/wacc/g/fcffScale", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(Object.keys(r.cycle.inputs).sort()).toEqual(
      ["fcff", "fcffScale", "g", "terminalNormalizedFcff", "wacc"].sort(),
    );
    expect(r.cycle.inputs.wacc).toBe(0.167512);
    expect(r.cycle.inputs.g).toBe(0.025);
    expect(r.cycle.inputs.fcffScale).toBe(1);
    expect(r.cycle.inputs.fcff).toEqual(CXMT_DEFAULT_INPUTS.cycle.fcff);
    expect(r.cycle.inputs.terminalNormalizedFcff).toBe(CXMT_DEFAULT_INPUTS.cycle.terminalNormalizedFcff);
  });

  it("paradigm.inputs 完整：全部 11 个生效字段", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(Object.keys(r.paradigm.inputs).sort()).toEqual(
      [
        "capex", "da", "g", "grossMargin", "minorityInterestRatio", "opexRatio",
        "revenue", "tax", "terminalGrossMargin", "wacc", "wcRatio",
      ].sort(),
    );
    expect(r.paradigm.inputs.revenue).toEqual(CXMT_DEFAULT_INPUTS.paradigm.revenue);
    expect(r.paradigm.inputs.wacc).toBe(0.167512);
  });

  it("回显数组是独立副本：改回显不影响默认常量与后续运行", () => {
    const r1 = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    r1.cycle.inputs.fcff[0] = 99999;
    r1.paradigm.inputs.revenue[0] = 99999;
    r1.paradigm.inputs.tax[0] = 99999;
    const r2 = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(CXMT_DEFAULT_INPUTS.cycle.fcff[0]).toBe(-348.222);
    expect(CXMT_DEFAULT_INPUTS.paradigm.revenue[0]).toBe(2798.25768);
    expect(CXMT_DEFAULT_INPUTS.paradigm.tax[0]).toBe(0);
    expect(r2.cycle.inputs.fcff).toEqual(CXMT_DEFAULT_INPUTS.cycle.fcff);
    expect(r2.outputHash).toBe(r1.outputHash);
  });
});

describe("CX-I-001 / CX-I-002 路径隔离（折现输入路径本地）", () => {
  it("只改 cycle WACC/scale：paradigm 完整结果（含哈希）逐位不变", () => {
    const base = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const mutated = clone(CXMT_DEFAULT_INPUTS);
    mutated.cycle.wacc = 0.19;
    mutated.cycle.fcffScale = 1.05;
    const r = computeCxmtDoubleBand(mutated);
    expect(r.paradigm.intermediateHash).toBe(base.paradigm.intermediateHash);
    expect(r.paradigm).toEqual(base.paradigm);
    expect(r.cycle.perShare).not.toBe(base.cycle.perShare);
  });

  it("只改 paradigm g/revenue：cycle 完整结果（含哈希）逐位不变", () => {
    const base = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const mutated = clone(CXMT_DEFAULT_INPUTS);
    mutated.paradigm.g = 0.015;
    mutated.paradigm.revenue = mutated.paradigm.revenue.map((v) => v * 1.1);
    const r = computeCxmtDoubleBand(mutated);
    expect(r.cycle.intermediateHash).toBe(base.cycle.intermediateHash);
    expect(r.cycle).toEqual(base.cycle);
    expect(r.paradigm.perShare).not.toBe(base.paradigm.perShare);
  });

  it("shared 命名空间只允许 netDebt/shares/currentPrice：shared.wacc/shared.g 是未知键", () => {
    const wacc = clone(CXMT_DEFAULT_INPUTS);
    (wacc.shared as unknown as Record<string, unknown>).wacc = 0.1;
    const errWacc = expectReject(wacc, "UNKNOWN_INPUT_KEY");
    expect(errWacc.errors.some((e) => e.path === "shared")).toBe(true);
    const g = clone(CXMT_DEFAULT_INPUTS);
    (g.shared as unknown as Record<string, unknown>).g = 0.02;
    expectReject(g, "UNKNOWN_INPUT_KEY");
  });

  it("缺失任一路径自有 wacc/g 即拒绝（无回落）", () => {
    const noCycleWacc = clone(CXMT_DEFAULT_INPUTS);
    delete (noCycleWacc.cycle as unknown as Record<string, unknown>).wacc;
    expectReject(noCycleWacc, "NON_FINITE");
    const noParadigmG = clone(CXMT_DEFAULT_INPUTS);
    delete (noParadigmG.paradigm as unknown as Record<string, unknown>).g;
    expectReject(noParadigmG, "NON_FINITE");
  });
});

describe("CX-P-001 / CX-P-002 单调性（固定种子随机）", () => {
  const rng = mulberry32(20260820);

  it("cycle WACC 上升 ⇒ cycle 每股价值不增加", () => {
    for (let k = 0; k < 25; k++) {
      const lo = 0.05 + rng() * 0.1; // (0.05, 0.15)
      const hi = lo + rng() * (0.5 - lo);
      const a = clone(CXMT_DEFAULT_INPUTS); a.cycle.wacc = lo;
      const b = clone(CXMT_DEFAULT_INPUTS); b.cycle.wacc = hi;
      const ra = computeCxmtDoubleBand(a);
      const rb = computeCxmtDoubleBand(b);
      expect(rb.cycle.perShare).toBeLessThanOrEqual(ra.cycle.perShare);
    }
  });

  it("paradigm g 上升（保持 WACC>g）⇒ paradigm 每股价值不下降", () => {
    for (let k = 0; k < 25; k++) {
      const gLo = rng() * 0.05;
      const gHi = gLo + rng() * (0.1 - gLo); // g 始终 < 0.1 < WACC
      const a = clone(CXMT_DEFAULT_INPUTS); a.paradigm.g = gLo;
      const b = clone(CXMT_DEFAULT_INPUTS); b.paradigm.g = gHi;
      const ra = computeCxmtDoubleBand(a);
      const rb = computeCxmtDoubleBand(b);
      expect(rb.paradigm.perShare).toBeGreaterThanOrEqual(ra.paradigm.perShare);
    }
  });
});

describe("CX-N 系列 fail-closed 负例", () => {
  it("cycle 路径 WACC≤g：阻断并指明 cycle 路径", () => {
    const v = clone(CXMT_DEFAULT_INPUTS); v.cycle.wacc = 0.02;
    const err = expectReject(v, "WACC_NOT_GREATER_THAN_G");
    expect(err.errors.some((e) => e.path === "cycle.wacc")).toBe(true);
  });

  it("paradigm 路径 WACC≤g：阻断并指明 paradigm 路径", () => {
    const v = clone(CXMT_DEFAULT_INPUTS); v.paradigm.g = 0.2;
    const err = expectReject(v, "WACC_NOT_GREATER_THAN_G");
    expect(err.errors.some((e) => e.code === "WACC_NOT_GREATER_THAN_G" && e.path === "paradigm.wacc")).toBe(true);
  });

  it("shares≤0 拒绝", () => {
    const v = clone(CXMT_DEFAULT_INPUTS); v.shared.shares = 0;
    expectReject(v, "SHARES_NOT_POSITIVE");
  });

  it("币种/单位错配拒绝（USD、错误单位、非 mid-year）", () => {
    const usd = clone(CXMT_DEFAULT_INPUTS); usd.currency = "USD";
    expectReject(usd, "UNIT_MISMATCH");
    const unit = clone(CXMT_DEFAULT_INPUTS); unit.unit_flow = "百万";
    expectReject(unit, "UNIT_MISMATCH");
    const conv = clone(CXMT_DEFAULT_INPUTS); conv.discount_convention = "year-end";
    expectReject(conv, "UNIT_MISMATCH");
  });

  it("期间标签身份绑定：等长但非 canonical 的 BAD-* 序列拒绝", () => {
    const bad = clone(CXMT_DEFAULT_INPUTS);
    bad.periods = [...CXMT_CANONICAL_PERIODS];
    bad.periods[0] = "BAD-2026E";
    expectReject(bad, "PERIOD_MISMATCH");
    const shifted = clone(CXMT_DEFAULT_INPUTS);
    shifted.periods = ([...CXMT_CANONICAL_PERIODS] as string[]).slice(1).concat(["FY2036E"]);
    expectReject(shifted, "PERIOD_MISMATCH");
    const truncated = clone(CXMT_DEFAULT_INPUTS);
    truncated.periods = [...CXMT_CANONICAL_PERIODS].slice(0, 9);
    expectReject(truncated, "PERIOD_MISMATCH");
  });

  it("序列长度与期间数错配拒绝", () => {
    const v = clone(CXMT_DEFAULT_INPUTS);
    v.cycle.fcff = v.cycle.fcff.slice(0, 9);
    expectReject(v, "SEQUENCE_LENGTH_MISMATCH");
  });

  it("非有限值拒绝（NaN/Infinity）", () => {
    const v = clone(CXMT_DEFAULT_INPUTS);
    v.cycle.fcff = [...v.cycle.fcff]; v.cycle.fcff[3] = Number.NaN;
    expectReject(v, "NON_FINITE");
    const inf = clone(CXMT_DEFAULT_INPUTS);
    inf.paradigm.revenue = [...inf.paradigm.revenue]; inf.paradigm.revenue[2] = Number.POSITIVE_INFINITY;
    expectReject(inf, "NON_FINITE");
  });

  it("类型严格拒绝：Symbol/BigInt/数字字符串/布尔一律 NON_FINITE 且不抛未类型化错误", () => {
    const sym = clone(CXMT_DEFAULT_INPUTS) as unknown as Record<string, unknown> & CxmtInputs;
    sym.cycle.fcff = [...sym.cycle.fcff]; (sym.cycle.fcff as unknown as unknown[])[3] = Symbol("x");
    expectReject(sym, "NON_FINITE");
    const big = clone(CXMT_DEFAULT_INPUTS) as unknown as Record<string, unknown> & CxmtInputs;
    big.paradigm.wcRatio = BigInt(10) as unknown as number;
    expectReject(big, "NON_FINITE");
    const str = clone(CXMT_DEFAULT_INPUTS);
    str.cycle.wacc = "0.16" as unknown as number;
    expectReject(str, "NON_FINITE");
    const bool = clone(CXMT_DEFAULT_INPUTS);
    bool.paradigm.g = true as unknown as number;
    expectReject(bool, "NON_FINITE");
  });

  it("毛利率/税率/少数股东比例越界拒绝", () => {
    const gm = clone(CXMT_DEFAULT_INPUTS); gm.paradigm.grossMargin = [...gm.paradigm.grossMargin]; gm.paradigm.grossMargin[0] = 1.2;
    expectReject(gm, "RATIO_OUT_OF_RANGE");
    const mi = clone(CXMT_DEFAULT_INPUTS); mi.paradigm.minorityInterestRatio = 1;
    expectReject(mi, "RATIO_OUT_OF_RANGE");
  });

  it("CX-X-001：BLTH 跨技能注入（顶层与命名空间内）一律拒绝", () => {
    const top = { ...clone(CXMT_DEFAULT_INPUTS), blth_peak_sales_2030: 88 } as unknown;
    expectReject(top, "UNKNOWN_INPUT_KEY");
    const ns = clone(CXMT_DEFAULT_INPUTS);
    (ns.cycle as unknown as Record<string, unknown>).blthWacc = 0.1;
    expectReject(ns, "UNKNOWN_INPUT_KEY");
  });

  it("非对象输入拒绝", () => {
    expectReject(null, "INPUT_NOT_OBJECT");
  });
});

describe("CX-C-001 源检查与 CX-R-001 回放", () => {
  it("source.cxmt_main_bs_balance 与 source.wacc_reasonability_band 永久为非阻断 fail warning；paradigm_status 为 info pass", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const byId = Object.fromEntries(r.checks.map((c) => [c.id, c]));
    expect(byId["source.cxmt_main_bs_balance"].status).toBe("fail");
    expect(byId["source.cxmt_main_bs_balance"].scope).toBe("source");
    expect(byId["source.cxmt_main_bs_balance"].blocking).toBe(false);
    expect(byId["source.wacc_reasonability_band"].status).toBe("fail");
    expect(byId["source.wacc_reasonability_band"].blocking).toBe(false);
    expect(byId["source.paradigm_status"].status).toBe("pass");
    expect(byId["source.paradigm_status"].severity).toBe("info");
    // 两条源失败同时进入结构化告警，供 UI 永久可见；engine 检查与 source 检查分离
    expect(r.structuredWarnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["source.cxmt_main_bs_balance", "source.wacc_reasonability_band"]),
    );
    // ComputeResult 契约的 warnings:string[] 投影结构化告警的用户可见 message
    expect(r.warnings).toEqual(r.structuredWarnings.map((w) => w.message));
    expect(r.checks.filter((c) => c.scope === "engine").every((c) => c.status === "pass")).toBe(true);
  });

  it("engine 阻断检查全部通过时，阻断失败数为 0", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(r.checks.filter((c) => c.blocking).every((c) => c.status === "pass")).toBe(true);
  });

  it("同版本同输入：outputHash 与两条 intermediateHash 逐位相同（两次独立运行）", () => {
    const a = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const b = computeCxmtDoubleBand(clone(CXMT_DEFAULT_INPUTS));
    expect(b.outputHash).toBe(a.outputHash);
    expect(b.cycle.intermediateHash).toBe(a.cycle.intermediateHash);
    expect(b.paradigm.intermediateHash).toBe(a.paradigm.intermediateHash);
    expect(a.outputHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(a.cycle.intermediateHash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("本地同步 SHA-256 与 Web Crypto 摘要逐位一致（同一 canonical 输入）", async () => {
    const sample = JSON.stringify({ a: 1, b: [1.5, -0.0, "x"] });
    const subtle = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sample))),
    )
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    expect(sha256HexSync(sample)).toBe(subtle);
  });

  it("输出包含 provenance/checksum 与 known limits，且不含源文档内容", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(r.provenance.sourceFiles).toHaveLength(2);
    r.provenance.sourceFiles.forEach((f) => expect(f.sha256).toMatch(/^[0-9a-f]{64}$/));
    expect(r.knownLimits.length).toBeGreaterThanOrEqual(3);
    expect(r.knownLimits.join(" ")).toContain("16.30 / 24.01 / 33.16");
    // 只携带 checksum 指针，不内嵌任何源文档内容
    expect(r.provenance.canonicalLocation).toBe("skills/equity/auditable-valuation-workbench/assets/source/");
  });
});

describe("CX-M-001 跨运行不可变性（审计与嵌套结果对象）", () => {
  it("改动首次返回的嵌套 checks/warnings/数组后，第二次运行仍返回完整且正确的 source/engine 审计", () => {
    const r1 = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    // 恶意破坏第一次结果的所有可变嵌套结构（冻结引用会抛 TypeError，同样视为未遂篡改）
    const attempt = (fn: () => void) => {
      try {
        fn();
      } catch {
        /* frozen reference: mutation rejected in place */
      }
    };
    for (const c of r1.checks) {
      attempt(() => { c.status = "not-run"; });
      attempt(() => { c.message = "tampered"; });
      attempt(() => { c.observed = "tampered"; });
    }
    attempt(() => { r1.warnings.length = 0; });
    attempt(() => { r1.warnings.push("tampered"); });
    attempt(() => { r1.structuredWarnings.length = 0; });
    attempt(() => { r1.structuredWarnings.push({ code: "tampered", message: "tampered" }); });
    attempt(() => { r1.knownLimits.length = 0; });
    attempt(() => { r1.provenance.canonicalLocation = "tampered"; });
    attempt(() => { r1.cycle.fcff[0] = 99999; });
    attempt(() => { r1.paradigm.netIncome[0] = 99999; });
    attempt(() => { r1.checks.length = 0; });

    const r2 = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const byId = Object.fromEntries(r2.checks.map((c) => [c.id, c]));
    expect(byId["source.cxmt_main_bs_balance"].status).toBe("fail");
    expect(byId["source.cxmt_main_bs_balance"].blocking).toBe(false);
    expect(byId["source.cxmt_main_bs_balance"].message).toContain("Checks!B15");
    expect(byId["source.wacc_reasonability_band"].status).toBe("fail");
    expect(byId["source.wacc_reasonability_band"].blocking).toBe(false);
    expect(byId["source.paradigm_status"].status).toBe("pass");
    expect(byId["source.paradigm_status"].severity).toBe("info");
    expect(r2.structuredWarnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["source.cxmt_main_bs_balance", "source.wacc_reasonability_band"]),
    );
    expect(r2.structuredWarnings.every((w) => w.code !== "tampered")).toBe(true);
    expect(r2.warnings.every((w) => w !== "tampered")).toBe(true);
    expect(r2.knownLimits.length).toBeGreaterThanOrEqual(3);
    expect(r2.provenance.canonicalLocation).toBe("skills/equity/auditable-valuation-workbench/assets/source/");
    expect(r2.cycle.fcff[0]).toBe(-348.222);
    expect(r2.paradigm.netIncome.length).toBe(10);
    expect(r2.confirmedBand.lower).toBeCloseTo(18.8925200630516, 6);
    expect(r2.confirmedBand.upper).toBeCloseTo(24.2112032700109, 6);
  });

  it("两次运行的结果不共享任何可变审计引用", () => {
    const r1 = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const r2 = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(r1.checks).not.toBe(r2.checks);
    for (let i = 0; i < Math.min(r1.checks.length, r2.checks.length); i++) {
      expect(r1.checks[i]).not.toBe(r2.checks[i]);
    }
    // warnings 是 string[]（primitive），引用分离但内容逐项一致
    expect(r1.warnings).not.toBe(r2.warnings);
    expect(r2.warnings).toEqual(r1.warnings);
    expect(r1.structuredWarnings).not.toBe(r2.structuredWarnings);
    // 数值与哈希仍然逐位一致
    expect(r2.outputHash).toBe(r1.outputHash);
    expect(r2.checks).toEqual(r1.checks);
  });
});

describe("CX-S-001 同步契约（ModelDefinition.compute 兼容）", () => {
  it("主入口同步返回 CxmtResult（非 Promise），可直接用于 compute: (inputs) => result", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(r instanceof Promise).toBe(false);
    expect(typeof (r as { then?: unknown }).then).not.toBe("function");
    expect(r.cycle.perShare).toBeCloseTo(18.8925200630516, 6);
  });
});

describe("CX-H-001 可信 SHA-256 向量（Node 22 crypto 逐位对拍；仅测试用 Node crypto）", () => {
  const nodeSha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

  it("标准向量：空串与 abc 命中固定常量，且与 Node crypto 一致", () => {
    expect(sha256HexSync("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256HexSync("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256HexSync("")).toBe(nodeSha256(""));
    expect(sha256HexSync("abc")).toBe(nodeSha256("abc"));
  });

  it("UTF-8 向量：多字节中文字符串与 Node crypto 逐位一致", () => {
    const utf8 = "CXMT 长鑫存储 双路径估值 ¥18.89–24.21/股 中位年折现";
    expect(sha256HexSync(utf8)).toBe(nodeSha256(utf8));
  });

  it("UTF-8 字节长度边界 54,55,56,63,64,119,120,127,128,183,247：纯 ASCII、2 字节与 3 字节结尾三种形态全部与 Node crypto 逐位一致（padding 块边界）", () => {
    for (const n of [54, 55, 56, 63, 64, 119, 120, 127, 128, 183, 247]) {
      const variants = [
        "a".repeat(n),                        // 纯 ASCII，字节长 = n
        "a".repeat(Math.max(0, n - 2)) + "é", // 2 字节收尾
        "a".repeat(Math.max(0, n - 3)) + "中", // 3 字节收尾
      ];
      for (const s of variants) {
        expect(new TextEncoder().encode(s).length).toBe(n); // 前置：字节长度恰为 n
        expect(sha256HexSync(s)).toBe(nodeSha256(s));
      }
    }
  });

  it("真实 CXMT 中间量：canonical JSON 的同步摘要与 Node crypto 逐位一致", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    for (const value of [r.cycle.intermediates, r.paradigm.intermediates]) {
      const canonical = canonicalize(value);
      expect(sha256HexSync(canonical)).toBe(nodeSha256(canonical));
    }
  });

  it("单字节改动必改摘要", () => {
    const a = "a".repeat(55);
    const b = "b" + a.slice(1);
    expect(sha256HexSync(a)).not.toBe(sha256HexSync(b));
  });
});

describe("CX-B-001 ModelDefinition.compute 兼容投影（blocker B）", () => {
  it("CxmtResult extends ComputeResult：outputs/cashflow/cashflowSeries/sensitivity/waterfall/warnings 全部就位", () => {
    const r = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(Object.keys(r.outputs).sort()).toEqual(
      [
        "bandLower", "bandUpper", "cycleEnterpriseValue", "cycleEquityValue", "cyclePerShare",
        "cycleTerminalShareOfEv", "paradigmEnterpriseValue", "paradigmEquityValue", "paradigmPerShare",
        "paradigmTerminalShareOfEv",
      ].sort(),
    );
    expect(r.outputs.cyclePerShare).toBeCloseTo(18.8925200630516, 6);
    expect(r.outputs.paradigmPerShare).toBeCloseTo(24.2112032700109, 6);
    expect(r.outputs.bandLower).toBeCloseTo(18.8925200630516, 6);
    expect(r.outputs.bandUpper).toBeCloseTo(24.2112032700109, 6);
    expect(r.cashflow).toHaveLength(10);
    expect(r.cashflow.map((row) => row.date)).toEqual([...CXMT_CANONICAL_PERIODS]);
    expect(r.cashflow[0]).toEqual({
      date: "FY2026E", label: "FY2026E",
      cycleFcff: r.cycle.fcff[0], cyclePv: r.cycle.pv[0],
      paradigmFcff: r.paradigm.fcff[0], paradigmPv: r.paradigm.pv[0],
    });
    expect(r.cashflowSeries.map((s) => s.key)).toEqual(["cycleFcff", "cyclePv", "paradigmFcff", "paradigmPv"]);
    // WP-25 engine-only：无 IRR/MOIC 网格、无开发瀑布，空数组为显式文档化的「不适用」
    expect(r.sensitivity).toEqual([]);
    expect(r.waterfall).toEqual([]);
    expect(r.warnings.every((w) => typeof w === "string")).toBe(true);
    expect(r.warnings).toEqual(r.structuredWarnings.map((w) => w.message));
  });

  it("cxmtComputeAssignable：编译期可赋给 ModelDefinition['compute']，运行时同步非 Promise", () => {
    const r = cxmtComputeAssignable(CXMT_DEFAULT_INPUTS as unknown as Inputs);
    expect(r instanceof Promise).toBe(false);
    expect(typeof (r as { then?: unknown }).then).not.toBe("function");
    expect(r.outputs.bandLower).toBeCloseTo(18.8925200630516, 6);
  });
});

describe("CX-I-003 折现输入单变量隔离（仅动折现，不混合 scale/revenue）", () => {
  it("仅改 cycle.wacc：paradigm 完整结果对象（含哈希）逐位不变", () => {
    const base = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const mutated = clone(CXMT_DEFAULT_INPUTS);
    mutated.cycle.wacc = 0.18;
    const r = computeCxmtDoubleBand(mutated);
    expect(r.paradigm).toEqual(base.paradigm);
    expect(r.paradigm.intermediateHash).toBe(base.paradigm.intermediateHash);
    expect(r.cycle.perShare).not.toBe(base.cycle.perShare);
  });

  it("仅改 paradigm.g：cycle 完整结果对象（含哈希）逐位不变", () => {
    const base = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const mutated = clone(CXMT_DEFAULT_INPUTS);
    mutated.paradigm.g = 0.02;
    const r = computeCxmtDoubleBand(mutated);
    expect(r.cycle).toEqual(base.cycle);
    expect(r.cycle.intermediateHash).toBe(base.cycle.intermediateHash);
    expect(r.paradigm.perShare).not.toBe(base.paradigm.perShare);
  });
});

describe("CX-N-002 抛错式强转对象（valueOf throws）", () => {
  it("结构化 NON_FINITE 拒绝，原始强转异常不泄漏", () => {
    const v = clone(CXMT_DEFAULT_INPUTS) as unknown as Record<string, unknown> & CxmtInputs;
    v.cycle.fcff = [...v.cycle.fcff];
    (v.cycle.fcff as unknown as unknown[])[2] = {
      valueOf() {
        throw new Error("coercion boom");
      },
    };
    const err = expectReject(v, "NON_FINITE");
    expect(err.errors.some((e) => e.path === "cycle.fcff[2]" && e.code === "NON_FINITE")).toBe(true);
    expect(err.message).not.toContain("coercion boom");
  });
});
