/**
 * WP-27：cxmt-double-band 工作台适配器测试。
 *
 * 锚点 = WP-24 characterization 黄金值（引擎逐字节保持 e48f253）：
 *   cycle 18.8925200630516 / paradigm 24.2112032700109。
 * 适配器不得重复公式：只验证投影、隔离与 fail-closed 行为。
 */
import { describe, expect, it } from "vitest";
import {
  cxmtDoubleBand,
  cxmtProjectInputs,
  computeCxmtWorkbench,
  CxmtAdapterError,
  type CxmtAdapterViolation,
} from "@/lib/engine/models/cxmt-double-band/model";
import { CXMT_DEFAULT_INPUTS } from "@/lib/engine/models/cxmt-double-band/defaults";
import { computeCxmtDoubleBand } from "@/lib/engine/models/cxmt-double-band/compute";
import { initialValues } from "@/lib/models/workbench/logic";
import { getModel, listModels } from "@/lib/engine/registry";

/** 断言抛出 CxmtAdapterError 并返回其违规列表。 */
function captureAdapterError(inputs: Record<string, unknown>): { errors: CxmtAdapterViolation[] } {
  try {
    computeCxmtWorkbench(inputs as never);
  } catch (e) {
    expect(e).toBeInstanceOf(CxmtAdapterError);
    return e as CxmtAdapterError;
  }
  throw new Error("expected CxmtAdapterError");
}

const CYCLE_ANCHOR = 18.8925200630516;
const PARADIGM_ANCHOR = 24.2112032700109;

function defaults(): Record<string, number | string> {
  return initialValues(cxmtDoubleBand.inputs);
}

const defaultResult = () => computeCxmtWorkbench(defaults());

describe("cxmt-double-band 适配器 — 黄金锚点", () => {
  it("元数据默认值复现 cycle 18.8925200630516 / paradigm 24.2112032700109", () => {
    const r = defaultResult();
    expect(r.outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
    expect(r.outputs.paradigmPerShare).toBeCloseTo(PARADIGM_ANCHOR, 12);
    expect(r.outputs.bandLower).toBeCloseTo(CYCLE_ANCHOR, 12);
    expect(r.outputs.bandUpper).toBeCloseTo(PARADIGM_ANCHOR, 12);
    expect(r.confirmedBand.rule).toBe("ordered-envelope-v1");
  });

  it("与引擎主入口对 canonical 默认输入的结果逐位一致", () => {
    const direct = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const adapted = defaultResult();
    expect(adapted.outputHash).toBe(direct.outputHash);
    expect(adapted.outputs.cyclePerShare).toBe(direct.outputs.cyclePerShare);
    expect(adapted.outputs.paradigmPerShare).toBe(direct.outputs.paradigmPerShare);
  });
});

describe("cxmt-double-band 适配器 — 路径本地与投影", () => {
  it("cycle 折现输入只影响周期路径；paradigm 折现输入只影响范式路径", () => {
    const base = defaultResult();
    const cycleMoved = computeCxmtWorkbench({ ...defaults(), cycle_wacc: 0.19 });
    expect(cycleMoved.outputs.cyclePerShare).not.toBeCloseTo(base.outputs.cyclePerShare, 6);
    expect(cycleMoved.outputs.paradigmPerShare).toBeCloseTo(PARADIGM_ANCHOR, 12);
    const paradigmMoved = computeCxmtWorkbench({ ...defaults(), paradigm_wacc: 0.15 });
    expect(paradigmMoved.outputs.paradigmPerShare).not.toBeCloseTo(base.outputs.paradigmPerShare, 6);
    expect(paradigmMoved.outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
  });

  it("范式收入缩放是显式命名的范式行系缩放，不作用于周期路径", () => {
    const scaled = computeCxmtWorkbench({ ...defaults(), paradigm_revenueScale: 1.1 });
    expect(scaled.outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
    expect(scaled.outputs.paradigmPerShare).not.toBeCloseTo(PARADIGM_ANCHOR, 6);
    expect(scaled.paradigm.inputs.revenue[0]).toBeCloseTo(CXMT_DEFAULT_INPUTS.paradigm.revenue[0] * 1.1, 12);
  });

  it("周期 FCFF 缩放同时作用于显式序列与归一化终值 FCFF", () => {
    const scaled = computeCxmtWorkbench({ ...defaults(), cycle_fcffScale: 0.5 });
    expect(scaled.cycle.inputs.fcff[0]).toBeCloseTo(CXMT_DEFAULT_INPUTS.cycle.fcff[0] * 0.5, 12);
    expect(scaled.cycle.inputs.terminalNormalizedFcff).toBeCloseTo(CXMT_DEFAULT_INPUTS.cycle.terminalNormalizedFcff * 0.5, 12);
  });

  it("投影结果是 fresh deep copy：修改投影不污染冻结默认模板", () => {
    const a = cxmtProjectInputs(defaults());
    a.cycle.fcff[0] = 999;
    a.paradigm.revenue[0] = 999;
    expect(CXMT_DEFAULT_INPUTS.cycle.fcff[0]).toBe(-348.222);
    expect(CXMT_DEFAULT_INPUTS.paradigm.revenue[0]).toBe(2798.25768);
    expect(defaultResult().outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
  });

  it("结果对象被调用方改动后，后续运行仍复现锚点（无状态泄漏）", () => {
    const r = defaultResult();
    r.cycle.fcff[0] = 0;
    r.outputs.cyclePerShare = 0;
    expect(defaultResult().outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
  });
});

describe("cxmt-double-band 适配器 — 失败关闭（拒绝，不回落）", () => {
  it("未知 key 与跨模型（cross-skill）数据 → CxmtAdapterError 拒绝（不静默忽略）", () => {
    expect(() => computeCxmtWorkbench({
      ...defaults(),
      "equity.blth-dcf": { per_share: 999 },
    } as unknown as Record<string, number | string>)).toThrowError(/equity\.blth-dcf \[UNKNOWN_INPUT_KEY\]/);
    const err = captureAdapterError({
      ...defaults(),
      wacc: 0.09,
      extra: 1,
    } as unknown as Record<string, number | string>);
    expect(err.errors.map((e) => e.code)).toEqual(["UNKNOWN_INPUT_KEY", "UNKNOWN_INPUT_KEY"]);
    expect(err.errors.map((e) => e.path).sort()).toEqual(["extra", "wacc"]);
  });

  it("已声明 key 显式提供非有限数值 / 错误类型 → 拒绝（不再回落 canonical 默认）", () => {
    const err = captureAdapterError({
      ...defaults(),
      shared_shares: Number.NaN,
      cycle_wacc: Infinity,
      paradigm_g: "not-a-number" as unknown as number,
    });
    expect(err.errors.map((e) => e.code)).toEqual(["NON_FINITE_OR_WRONG_TYPE", "NON_FINITE_OR_WRONG_TYPE", "NON_FINITE_OR_WRONG_TYPE"]);
    expect(err.errors.map((e) => e.path)).toEqual(["shared_shares", "cycle_wacc", "paradigm_g"]);
  });

  it("缺失的已声明 key → canonical 默认值（唯一允许的回落）", () => {
    const partial = initialValues(cxmtDoubleBand.inputs) as Record<string, unknown>;
    delete partial.cycle_wacc;
    delete partial.shared_currentPrice;
    const r = computeCxmtWorkbench(partial as never);
    expect(r.outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
    expect(r.outputs.paradigmPerShare).toBeCloseTo(PARADIGM_ANCHOR, 12);
    expect(r.workbenchContext.effectiveInput.currentPrice).toBeCloseTo(CXMT_DEFAULT_INPUTS.shared.currentPrice ?? 0, 12);
  });
});

describe("cxmt-double-band 适配器 — workbenchContext / sources / 安全限制投影", () => {
  it("workbenchContext 回显生效输入原值（frozen、copy-safe、随输入变化）", () => {
    const base = defaultResult();
    const ctx = base.workbenchContext;
    expect(ctx.effectiveInput.netDebt).toBeCloseTo(CXMT_DEFAULT_INPUTS.shared.netDebt, 12);
    expect(ctx.effectiveInput.shares).toBeCloseTo(CXMT_DEFAULT_INPUTS.shared.shares, 12);
    expect(ctx.effectiveInput.currentPrice).toBeCloseTo(52.95, 12);
    expect(ctx.currency).toBe("CNY");
    expect(ctx.unitFlow).toBe("亿元");
    expect(ctx.unitShares).toBe("亿股");
    expect(ctx.unitPerShare).toBe("元/股");
    expect(ctx.periods[0]).toBe("FY2026E");
    expect(ctx.periods[ctx.periods.length - 1]).toBe("FY2035E");
    expect(ctx.discountConvention).toBe("mid-year");
    // frozen：调用方不可改写回显。
    expect(Object.isFrozen(ctx)).toBe(true);
    expect(Object.isFrozen(ctx.effectiveInput)).toBe(true);
    expect(Object.isFrozen(ctx.periods)).toBe(true);
    // 生效输入回显随编辑值变化（现价进入回显，UI 不再自行推导）。
    const moved = computeCxmtWorkbench({ ...defaults(), shared_netDebt: 100, shared_currentPrice: 60.5 });
    expect(moved.workbenchContext.effectiveInput.netDebt).toBeCloseTo(100, 12);
    expect(moved.workbenchContext.effectiveInput.currentPrice).toBeCloseTo(60.5, 12);
  });

  it("sources 直接派生自不可变 provenance：两个 canonical 校验和齐全、跨运行 fresh/immutable", () => {
    const a = defaultResult();
    const b = computeCxmtWorkbench({ ...defaults(), cycle_wacc: 0.19 });
    for (const r of [a, b]) {
      expect(r.sources).toHaveLength(2);
      expect(r.sources.map((s) => s.checksum)).toEqual([
        "sha256:56077620224279fb9e398368f5253401cc02de07e866ec259a9603317230968f",
        "sha256:0864570995d8c6919e86acba0640ccc0b60e749d9dcfa41eb13289adae498584",
      ]);
      for (const s of r.sources) {
        expect(s.accessScope).toBe("private-release");
        expect(s.locator).toContain("sha256 ");
        expect(s.extractionScript).toBe("scripts/characterize-cxmt.mjs");
        expect(s.extractionVersion).toBe("1.0.0");
      }
    }
    // fresh：两次运行返回独立数组/对象副本。
    expect(a.sources).not.toBe(b.sources);
    expect(a.sources[0]).not.toBe(b.sources[0]);
    // 不可变底座：provenance 冻结模板未被污染。
    expect(a.provenance.sourceFiles).toBe(b.provenance.sourceFiles);
  });

  it("workbenchKnownLimits 排除历史数值锚点并附通用说明；引擎 knownLimits 原文保留", () => {
    const r = defaultResult();
    for (const anchor of [16.3, 24.01, 33.16]) {
      expect(r.workbenchKnownLimits.some((l) => l.includes(String(anchor)))).toBe(false);
    }
    expect(r.workbenchKnownLimits.some((l) => l.includes("earlier formula versions"))).toBe(false);
    expect(r.workbenchKnownLimits.some((l) => l.includes("Historical formula-version anchors are excluded"))).toBe(true);
    // 引擎侧原文逐字节保留（不改动冻结引擎字节）。
    expect(r.knownLimits).toContain("Historical anchors 16.30 / 24.01 / 33.16 belong to earlier formula versions and must never mix with this band.");
  });
});

describe("cxmt-double-band 适配器 — 字段与注册表规范", () => {
  it("所有输入字段带 group/min/max/有限 default，输出带 format", () => {
    for (const f of cxmtDoubleBand.inputs) {
      expect(f.group.length).toBeGreaterThan(0);
      expect(typeof f.default).toBe("number");
      expect(Number.isFinite(f.default as number)).toBe(true);
      expect(f.min).toBeDefined();
      expect(f.max).toBeDefined();
      expect((f.min as number) <= (f.default as number)).toBe(true);
      expect((f.default as number) <= (f.max as number)).toBe(true);
    }
    for (const o of cxmtDoubleBand.outputs) {
      expect(["pct", "x", "currency", "number"]).toContain(o.format);
    }
  });

  it("registry 注册 cxmt-double-band 且未伪造发布版本（预发布，version 缺席）", () => {
    expect(listModels().map((m) => m.id)).toContain("cxmt-double-band");
    const model = getModel("cxmt-double-band");
    expect(model).toBeDefined();
    expect(model!.compute).toBe(computeCxmtWorkbench);
    // releases.json 未登记发布行 → withVersion 原样返回，版本元数据显式缺席。
    expect(model!.version).toBeUndefined();
  });

  it("其余已注册引擎不受影响（blth/core 快速回归）", () => {
    expect(getModel("blth-dcf")).toBeDefined();
    expect(getModel("valuation-model-core")).toBeDefined();
    expect(defaultResult().engineVersion).toBe("1.0.0");
  });
});
