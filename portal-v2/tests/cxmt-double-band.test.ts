/**
 * WP-25：equity.cxmt-double-band 引擎聚焦测试（规格 §8.5 最低测试集 + 随机性质用例）。
 *
 * 黄金期望值来自 tests/fixtures/cxmt-double-band.golden.json —— WP-24 characterization
 * canonical fixture 的逐字副本（源 workbook sha256 记录在 fixture.source），
 * 绝对容差 1e-6。随机用例使用固定种子的 mulberry32，可离线复现。
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  computeCxmtDoubleBand,
  CXMT_DEFAULT_INPUTS,
  CXMT_FORBIDDEN_STALE_ANCHORS,
  CxmtInputError,
  type CxmtInputs,
} from "@/lib/engine/models/cxmt-double-band";

const FIXTURE = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "cxmt-double-band.golden.json"), "utf8"),
) as {
  normalized_inputs: CxmtInputs;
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

describe("CX-G-001 黄金默认输入（绝对容差 1e-6）", () => {
  it("引擎默认输入与 canonical fixture normalized_inputs 一致", () => {
    expect(CXMT_DEFAULT_INPUTS).toEqual(FIXTURE.normalized_inputs);
  });

  it("cycle 路径全部桥值命中黄金值", async () => {
    const r = await computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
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

  it("paradigm 路径全部桥值命中黄金值", async () => {
    const r = await computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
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

  it("confirmed band = [18.8925…, 24.2112…]，规则 ordered-envelope-v1", async () => {
    const r = await computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(r.confirmedBand.rule).toBe("ordered-envelope-v1");
    expect(r.confirmedBand.lower).toBeCloseTo(18.8925200630516, 6);
    expect(r.confirmedBand.upper).toBeCloseTo(24.2112032700109, 6);
    expect(r.confirmedBand.lower).toBeLessThanOrEqual(Math.min(r.cycle.perShare, r.paradigm.perShare));
    expect(r.confirmedBand.upper).toBeGreaterThanOrEqual(Math.max(r.cycle.perShare, r.paradigm.perShare));
  });

  it("陈旧锚点 16.3/24.01/33.16 永不出现在带端点（0.01 邻域）", async () => {
    const r = await computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    for (const anchor of CXMT_FORBIDDEN_STALE_ANCHORS) {
      for (const endpoint of [r.confirmedBand.lower, r.confirmedBand.upper]) {
        expect(Math.abs(endpoint - anchor)).toBeGreaterThan(0.01);
      }
    }
  });
});

describe("CX-I-001 / CX-I-002 路径隔离", () => {
  it("只改 cycle WACC/scale：paradigm 中间哈希与输出逐位不变", async () => {
    const base = await computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const mutated = clone(CXMT_DEFAULT_INPUTS);
    mutated.cycle.wacc = 0.19;
    mutated.cycle.fcffScale = 1.05;
    const r = await computeCxmtDoubleBand(mutated);
    expect(r.paradigm.intermediateHash).toBe(base.paradigm.intermediateHash);
    expect(r.paradigm.perShare).toBe(base.paradigm.perShare);
    expect(r.paradigm.fcff).toEqual(base.paradigm.fcff);
    expect(r.paradigm.enterpriseValue).toBe(base.paradigm.enterpriseValue);
    expect(r.cycle.perShare).not.toBe(base.cycle.perShare);
  });

  it("只改 paradigm g/revenue：cycle 中间哈希与输出逐位不变", async () => {
    const base = await computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const mutated = clone(CXMT_DEFAULT_INPUTS);
    mutated.paradigm.g = 0.015;
    mutated.paradigm.revenue = mutated.paradigm.revenue.map((v) => v * 1.1);
    const r = await computeCxmtDoubleBand(mutated);
    expect(r.cycle.intermediateHash).toBe(base.cycle.intermediateHash);
    expect(r.cycle.perShare).toBe(base.cycle.perShare);
    expect(r.cycle.fcff).toEqual(base.cycle.fcff);
    expect(r.cycle.enterpriseValue).toBe(base.cycle.enterpriseValue);
    expect(r.paradigm.perShare).not.toBe(base.paradigm.perShare);
  });
});

describe("CX-P-001 / CX-P-002 单调性（固定种子随机）", () => {
  const rng = mulberry32(20260820);

  it("cycle WACC 上升 ⇒ cycle 每股价值不增加", async () => {
    for (let k = 0; k < 25; k++) {
      const lo = 0.05 + rng() * 0.1; // (0.05, 0.15)
      const hi = lo + rng() * (0.5 - lo);
      const a = clone(CXMT_DEFAULT_INPUTS); a.cycle.wacc = lo;
      const b = clone(CXMT_DEFAULT_INPUTS); b.cycle.wacc = hi;
      const ra = await computeCxmtDoubleBand(a);
      const rb = await computeCxmtDoubleBand(b);
      expect(rb.cycle.perShare).toBeLessThanOrEqual(ra.cycle.perShare);
    }
  });

  it("paradigm g 上升（保持 WACC>g）⇒ paradigm 每股价值不下降", async () => {
    for (let k = 0; k < 25; k++) {
      const gLo = rng() * 0.05;
      const gHi = gLo + rng() * (0.1 - gLo); // g 始终 < 0.1 < WACC
      const a = clone(CXMT_DEFAULT_INPUTS); a.paradigm.g = gLo;
      const b = clone(CXMT_DEFAULT_INPUTS); b.paradigm.g = gHi;
      const ra = await computeCxmtDoubleBand(a);
      const rb = await computeCxmtDoubleBand(b);
      expect(rb.paradigm.perShare).toBeGreaterThanOrEqual(ra.paradigm.perShare);
    }
  });
});

describe("CX-N 系列 fail-closed 负例", () => {
  const expectReject = async (inputs: unknown, code: string) => {
    await expect(computeCxmtDoubleBand(inputs)).rejects.toBeInstanceOf(CxmtInputError);
    try {
      await computeCxmtDoubleBand(inputs);
    } catch (e) {
      const err = e as CxmtInputError;
      expect(err.errors.some((v) => v.code === code)).toBe(true);
    }
  };

  it("cycle 路径 WACC≤g：阻断并指明 cycle 路径", async () => {
    const v = clone(CXMT_DEFAULT_INPUTS); v.cycle.wacc = 0.02;
    await expectReject(v, "WACC_NOT_GREATER_THAN_G");
    const errors = (await computeCxmtDoubleBand(v).catch((e) => e as CxmtInputError)).errors;
    expect(errors.some((e) => e.path === "cycle.wacc")).toBe(true);
  });

  it("paradigm 路径 WACC≤g：阻断并指明 paradigm 路径（shared WACC 合法）", async () => {
    const v = clone(CXMT_DEFAULT_INPUTS); v.paradigm.g = 0.2;
    const errors = (await computeCxmtDoubleBand(v).catch((e) => e as CxmtInputError)).errors;
    expect(errors.some((e) => e.code === "WACC_NOT_GREATER_THAN_G" && e.path === "paradigm.wacc")).toBe(true);
  });

  it("shares≤0 拒绝", async () => {
    const v = clone(CXMT_DEFAULT_INPUTS); v.shared.shares = 0;
    await expectReject(v, "SHARES_NOT_POSITIVE");
  });

  it("币种/单位错配拒绝（USD、错误单位、非 mid-year）", async () => {
    const usd = clone(CXMT_DEFAULT_INPUTS); usd.currency = "USD";
    await expectReject(usd, "UNIT_MISMATCH");
    const unit = clone(CXMT_DEFAULT_INPUTS); unit.unit_flow = "百万";
    await expectReject(unit, "UNIT_MISMATCH");
    const conv = clone(CXMT_DEFAULT_INPUTS); conv.discount_convention = "year-end";
    await expectReject(conv, "UNIT_MISMATCH");
  });

  it("期间数与序列长度错配拒绝", async () => {
    const v = clone(CXMT_DEFAULT_INPUTS);
    v.periods = v.periods.slice(0, 9);
    await expectReject(v, "SEQUENCE_LENGTH_MISMATCH");
  });

  it("非有限值拒绝", async () => {
    const v = clone(CXMT_DEFAULT_INPUTS);
    v.cycle.fcff = [...v.cycle.fcff]; v.cycle.fcff[3] = Number.NaN;
    await expectReject(v, "NON_FINITE");
  });

  it("毛利率/税率/少数股东比例越界拒绝", async () => {
    const gm = clone(CXMT_DEFAULT_INPUTS); gm.paradigm.grossMargin = [...gm.paradigm.grossMargin]; gm.paradigm.grossMargin[0] = 1.2;
    await expectReject(gm, "RATIO_OUT_OF_RANGE");
    const mi = clone(CXMT_DEFAULT_INPUTS); mi.paradigm.minorityInterestRatio = 1;
    await expectReject(mi, "RATIO_OUT_OF_RANGE");
  });

  it("CX-X-001：BLTH 跨技能注入（顶层与命名空间内）一律拒绝", async () => {
    const top = { ...clone(CXMT_DEFAULT_INPUTS), blth_peak_sales_2030: 88 } as unknown;
    await expectReject(top, "UNKNOWN_INPUT_KEY");
    const ns = clone(CXMT_DEFAULT_INPUTS);
    (ns.cycle as unknown as Record<string, unknown>).blthWacc = 0.1;
    await expectReject(ns, "UNKNOWN_INPUT_KEY");
  });

  it("非对象输入拒绝", async () => {
    await expectReject(null, "INPUT_NOT_OBJECT");
  });
});

describe("CX-C-001 源检查与 CX-R-001 回放", () => {
  it("source.cxmt_main_bs_balance 与 source.wacc_reasonability_band 永久为非阻断 fail warning；paradigm_status 为 info pass", async () => {
    const r = await computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const byId = Object.fromEntries(r.checks.map((c) => [c.id, c]));
    expect(byId["source.cxmt_main_bs_balance"].status).toBe("fail");
    expect(byId["source.cxmt_main_bs_balance"].scope).toBe("source");
    expect(byId["source.cxmt_main_bs_balance"].blocking).toBe(false);
    expect(byId["source.wacc_reasonability_band"].status).toBe("fail");
    expect(byId["source.wacc_reasonability_band"].blocking).toBe(false);
    expect(byId["source.paradigm_status"].status).toBe("pass");
    expect(byId["source.paradigm_status"].severity).toBe("info");
    // 两条源失败同时进入 warnings，供 UI 永久可见；engine 检查与 source 检查分离
    expect(r.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["source.cxmt_main_bs_balance", "source.wacc_reasonability_band"]),
    );
    expect(r.checks.filter((c) => c.scope === "engine").every((c) => c.status === "pass")).toBe(true);
  });

  it("engine 阻断检查全部通过时，阻断失败数为 0", async () => {
    const r = await computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(r.checks.filter((c) => c.blocking).every((c) => c.status === "pass")).toBe(true);
  });

  it("同版本同输入：outputHash 与两条 intermediateHash 逐位相同（两次独立运行）", async () => {
    const a = await computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const b = await computeCxmtDoubleBand(clone(CXMT_DEFAULT_INPUTS));
    expect(b.outputHash).toBe(a.outputHash);
    expect(b.cycle.intermediateHash).toBe(a.cycle.intermediateHash);
    expect(b.paradigm.intermediateHash).toBe(a.paradigm.intermediateHash);
    expect(a.outputHash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("输出包含 provenance/checksum 与 known limits，且不含源文档内容", async () => {
    const r = await computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    expect(r.provenance.sourceFiles).toHaveLength(2);
    r.provenance.sourceFiles.forEach((f) => expect(f.sha256).toMatch(/^[0-9a-f]{64}$/));
    expect(r.knownLimits.length).toBeGreaterThanOrEqual(3);
    expect(r.knownLimits.join(" ")).toContain("16.30 / 24.01 / 33.16");
    // 只携带 checksum 指针，不内嵌任何源文档内容
    expect(r.provenance.canonicalLocation).toBe("skills/equity/auditable-valuation-workbench/assets/source/");
  });
});
