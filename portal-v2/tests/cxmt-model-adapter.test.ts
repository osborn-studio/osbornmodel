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
        expect(s.extraction.script).toBe("scripts/characterize-cxmt.mjs");
        expect(s.extraction.version).toBe("1.0.0");
        expect(s.canonical.location).toBe("skills/equity/auditable-valuation-workbench/assets/source/");
        expect(s.canonical.fixtureKind).toBe("source-workbook-golden");
        expect(s.canonical.schema).toBe("osborn.cxmt-double-band.characterization.v1");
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
      expect(f.max).toBeDefined();
      // WP-27 final（Blocker 2）：shared_shares 不设单字段 min（≤0 穿透到跨字段
      // 分发返回 SHARES_NOT_POSITIVE）；其余字段仍带 min。
      if (f.key !== "shared_shares") {
        expect(f.min).toBeDefined();
        expect((f.min as number) <= (f.default as number)).toBe(true);
      } else {
        expect(f.min).toBeUndefined();
      }
      expect((f.default as number) <= (f.max as number)).toBe(true);
    }
    for (const o of cxmtDoubleBand.outputs) {
      expect(["pct", "x", "currency", "number"]).toContain(o.format);
    }
  });

  it("registry 注册 cxmt-double-band 且带已发布版本元数据（WP-29 1.0.0）", () => {
    expect(listModels().map((m) => m.id)).toContain("cxmt-double-band");
    const model = getModel("cxmt-double-band");
    expect(model).toBeDefined();
    expect(model!.compute).toBe(computeCxmtWorkbench);
    // releases.json 已登记 1.0.0 → withVersion 注入版本元数据（单一来源）。
    expect(model!.version).toBe("1.0.0");
    expect(model!.inputSchemaVersion).toBe("1.0.0");
    expect(model!.outputSchemaVersion).toBe("1.0.0");
  });

  it("其余已注册引擎不受影响（blth/core 快速回归）", () => {
    expect(getModel("blth-dcf")).toBeDefined();
    expect(getModel("valuation-model-core")).toBeDefined();
    expect(defaultResult().engineVersion).toBe("1.0.0");
  });
});

describe("WP-27 final — Blocker 3：显式 undefined 与键缺席的区分（hasOwnProperty）", () => {
  it("{ shared_shares: undefined } → CxmtAdapterError（显式 undefined 不回落默认）", () => {
    const err = captureAdapterError({ ...defaults(), shared_shares: undefined });
    expect(err.errors.map((e) => e.code)).toEqual(["NON_FINITE_OR_WRONG_TYPE"]);
    expect(err.errors.map((e) => e.path)).toEqual(["shared_shares"]);
    expect(err.errors[0].message).toContain("undefined");
  });

  it("每个数值字段对显式 undefined / null / string / boolean / NaN / Infinity 全部拒绝", () => {
    const bad: unknown[] = [undefined, null, "x", true, Number.NaN, Infinity, -Infinity];
    for (const key of [
      "shared_netDebt", "shared_shares", "shared_currentPrice",
      "cycle_wacc", "cycle_g", "cycle_fcffScale", "cycle_terminalNormalizedFcff",
      "paradigm_wacc", "paradigm_g", "paradigm_revenueScale",
    ]) {
      for (const value of bad) {
        const err = captureAdapterError({ ...defaults(), [key]: value } as Record<string, unknown>);
        const hit = err.errors.find((e) => e.path === key);
        expect(hit, `${key} = ${String(value)} 应被拒绝`).toBeDefined();
        expect(hit!.code).toBe("NON_FINITE_OR_WRONG_TYPE");
      }
    }
  });

  it("键完全缺席（hasOwnProperty=false）→ canonical 默认值，成功复现锚点", () => {
    const partial = initialValues(cxmtDoubleBand.inputs) as Record<string, unknown>;
    for (const key of ["shared_netDebt", "shared_shares", "shared_currentPrice", "cycle_wacc", "paradigm_g"]) {
      delete partial[key];
    }
    const r = computeCxmtWorkbench(partial as never);
    expect(r.outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
    expect(r.outputs.paradigmPerShare).toBeCloseTo(PARADIGM_ANCHOR, 12);
  });
});

describe("WP-27 final — Blocker 5：sources 每次运行 fresh 且深冻结", () => {
  it("数组与每个 source 对象（含嵌套 extraction/canonical 元数据对象）均 Object.isFrozen", () => {
    const r = defaultResult();
    expect(Object.isFrozen(r.sources)).toBe(true);
    for (const s of r.sources) {
      expect(Object.isFrozen(s)).toBe(true);
      expect(Object.isFrozen(s.extraction)).toBe(true);
      expect(Object.isFrozen(s.canonical)).toBe(true);
    }
  });

  it("尝试改动 source 字段被冻结拒绝（ESM 严格模式抛 TypeError），值不变", () => {
    const r = defaultResult();
    const attempt = () => {
      (r.sources[0] as unknown as { checksum: string }).checksum = "sha256:tampered";
    };
    expect(attempt).toThrowError(TypeError); // 深冻结 → 严格模式赋值被拒
    expect(r.sources[0].checksum).toBe("sha256:56077620224279fb9e398368f5253401cc02de07e866ec259a9603317230968f");
  });

  it("尝试改动嵌套元数据（extraction.script / canonical.location）同样被冻结拒绝", () => {
    const r = defaultResult();
    expect(() => {
      (r.sources[0].extraction as unknown as { script: string }).script = "tampered.mjs";
    }).toThrowError(TypeError);
    expect(() => {
      (r.sources[0].canonical as unknown as { location: string }).location = "tampered/";
    }).toThrowError(TypeError);
    expect(r.sources[0].extraction.script).toBe("scripts/characterize-cxmt.mjs");
    expect(r.sources[0].canonical.location).toBe("skills/equity/auditable-valuation-workbench/assets/source/");
  });

  it("嵌套元数据对象跨运行 fresh（两次运行不共享同一嵌套对象身份）", () => {
    const a = defaultResult();
    const b = defaultResult();
    expect(a.sources[0].extraction).not.toBe(b.sources[0].extraction);
    expect(a.sources[0].canonical).not.toBe(b.sources[0].canonical);
  });

  it("改动尝试之后的运行仍返回 pristine sources（跨运行无污染、fresh 副本）", () => {
    const a = defaultResult();
    expect(() => {
      (a.sources[0] as unknown as { title: string }).title = "tampered";
    }).toThrowError(TypeError);
    const b = defaultResult();
    expect(b.sources[0].title).not.toBe("tampered");
    expect(b.sources).not.toBe(a.sources);
    expect(b.sources[0]).not.toBe(a.sources[0]);
  });

  it("共享 durable 派生仍可读取冻结数组（withDerivedAuditMetadata 同构读取）", () => {
    const r = defaultResult();
    const read = r.sources.map((s) => ({ id: s.id, checksum: s.checksum }));
    expect(read).toHaveLength(2);
    expect(read[0].id).toBe(r.sources[0].id);
  });
});

describe("WP-27 final — Blocker 4：workbenchDisplay 预格式化投影", () => {
  it("display 提供资本结构 / 双路径 / 区间的 copy-safe 展示串与单位/期间/折现惯例", () => {
    const r = defaultResult();
    const d = r.workbenchDisplay;
    expect(d.capitalStructure.currentPrice).toContain("52.95");
    expect(d.capitalStructure.currentPrice).toContain("元/股");
    expect(d.capitalStructure.currencyAndUnits).toContain("CNY");
    expect(d.capitalStructure.periods).toContain("FY2026E");
    expect(d.capitalStructure.discountConvention).toContain("mid-year");
    expect(d.cycle.perShare).toContain(`${CYCLE_ANCHOR.toFixed(3)}`);
    expect(d.paradigm.perShare).toContain(`${PARADIGM_ANCHOR.toFixed(3)}`);
    expect(d.band.lower).toContain(`${CYCLE_ANCHOR.toFixed(3)}`);
    expect(d.band.upper).toContain(`${PARADIGM_ANCHOR.toFixed(3)}`);
    expect(d.band.rule).toBe("ordered-envelope-v1");
    // 百分比换算在适配器完成（×100 后带 %）。
    expect(d.cycle.wacc).toMatch(/^\d+\.\d{2}%$/);
    expect(d.paradigm.g).toMatch(/^\d+\.\d{2}%$/);
    expect(d.cycle.terminalShareOfEv).toMatch(/%$/);
  });

  it("display 随编辑值变化（现价/净负债编辑反映到展示串）", () => {
    const r = computeCxmtWorkbench({ ...defaults(), shared_currentPrice: 60.5, shared_netDebt: 100 });
    expect(r.workbenchDisplay.capitalStructure.currentPrice).toContain("60.50");
    expect(r.workbenchDisplay.capitalStructure.netDebt).toContain("100.00");
  });

  it("display 对象 frozen；workbenchContext 与 display 同源（currentPrice 一致）", () => {
    const r = defaultResult();
    expect(Object.isFrozen(r.workbenchDisplay)).toBe(true);
    expect(Object.isFrozen(r.workbenchDisplay.capitalStructure)).toBe(true);
    expect(r.workbenchDisplay.capitalStructure.currentPrice).toContain(
      r.workbenchContext.effectiveInput.currentPrice.toFixed(2),
    );
  });
});

describe("WP-27 final — Blocker 2：durable prepareRun 的稳定 SHARES_NOT_POSITIVE", () => {
  it("prepareRun({shared_shares: 0}) → RunServiceError code=SHARES_NOT_POSITIVE（先于发布行检查）", async () => {
    const { prepareRun, RunServiceError } = await import("@/lib/runs/service");
    const inputs = { ...defaults(), shared_shares: 0 };
    await expect(prepareRun({
      model: cxmtDoubleBand,
      rawInputs: inputs,
      idempotencyKey: "cxmt-shares-0001",
    })).rejects.toMatchObject({ code: "SHARES_NOT_POSITIVE", httpStatus: 422 });
    try {
      await prepareRun({ model: cxmtDoubleBand, rawInputs: inputs, idempotencyKey: "cxmt-shares-0002" });
    } catch (e) {
      expect(e).toBeInstanceOf(RunServiceError);
      expect((e as InstanceType<typeof RunServiceError>).details?.join("; ")).toContain("shared_shares");
    }
  });

  it("prepareRun({shared_shares: -5}) → 同一稳定 code；路径本地 WACC≤g 仍为 WACC_NOT_GREATER_THAN_G", async () => {
    const { prepareRun } = await import("@/lib/runs/service");
    await expect(prepareRun({
      model: cxmtDoubleBand,
      rawInputs: { ...defaults(), shared_shares: -5 },
      idempotencyKey: "cxmt-shares-0003",
    })).rejects.toMatchObject({ code: "SHARES_NOT_POSITIVE" });
    await expect(prepareRun({
      model: cxmtDoubleBand,
      rawInputs: { ...defaults(), cycle_wacc: 0.05, cycle_g: 0.05 },
      idempotencyKey: "cxmt-shares-0004",
    })).rejects.toMatchObject({ code: "WACC_NOT_GREATER_THAN_G" });
  });
});

describe("WP-27 acceptance — context/display 全字段严格回显（UI/证据/审计唯一数据源）", () => {
  it("workbenchContext 逐字段等于 canonical 常量/生效输入（含路径本地 WACC/g 原值）", () => {
    const r = defaultResult();
    const ctx = r.workbenchContext;
    expect(ctx.cycleWacc).toBe(CXMT_DEFAULT_INPUTS.cycle.wacc);
    expect(ctx.cycleG).toBe(CXMT_DEFAULT_INPUTS.cycle.g);
    expect(ctx.paradigmWacc).toBe(CXMT_DEFAULT_INPUTS.paradigm.wacc);
    expect(ctx.paradigmG).toBe(CXMT_DEFAULT_INPUTS.paradigm.g);
    expect(ctx.currency).toBe(CXMT_DEFAULT_INPUTS.currency);
    expect(ctx.unitFlow).toBe(CXMT_DEFAULT_INPUTS.unit_flow);
    expect(ctx.unitShares).toBe(CXMT_DEFAULT_INPUTS.unit_shares);
    expect(ctx.unitPerShare).toBe(CXMT_DEFAULT_INPUTS.unit_per_share);
    expect(ctx.unitPerShareEvidence).toBe(`${CXMT_DEFAULT_INPUTS.currency}/share`);
    expect([...ctx.periods]).toEqual([...CXMT_DEFAULT_INPUTS.periods]);
    expect(ctx.periodLabel).toBe(`${CXMT_DEFAULT_INPUTS.periods[0]}–${CXMT_DEFAULT_INPUTS.periods[CXMT_DEFAULT_INPUTS.periods.length - 1]}`);
    expect(ctx.discountConvention).toBe(CXMT_DEFAULT_INPUTS.discount_convention);
  });

  it("context 回显随编辑值变化（cycle_wacc / paradigm_g 编辑反映到 context 原值）", () => {
    const r = computeCxmtWorkbench({ ...defaults(), cycle_wacc: 0.19, paradigm_g: 0.03 });
    expect(r.workbenchContext.cycleWacc).toBe(0.19);
    expect(r.workbenchContext.paradigmG).toBe(0.03);
    expect(r.workbenchContext.paradigmWacc).toBe(CXMT_DEFAULT_INPUTS.paradigm.wacc);
    // display 的路径 WACC/g 展示串与 context 原值同源（×100 换算在适配器完成）。
    expect(r.workbenchDisplay.cycle.wacc).toBe(`${(0.19 * 100).toFixed(2)}%`);
    expect(r.workbenchDisplay.paradigm.g).toBe(`${(0.03 * 100).toFixed(2)}%`);
  });

  it("display.series 表头单位串完全来自 context.unitFlow（FCFF/PV 单位不自嵌）", () => {
    const r = defaultResult();
    const s = r.workbenchDisplay.series;
    expect(s.cycleFcffHeader).toBe(`周期路径 FCFF（${CXMT_DEFAULT_INPUTS.unit_flow}）`);
    expect(s.cyclePvHeader).toBe(`周期路径 PV（${CXMT_DEFAULT_INPUTS.unit_flow}）`);
    expect(s.paradigmFcffHeader).toBe(`范式路径 FCFF（${CXMT_DEFAULT_INPUTS.unit_flow}）`);
    expect(s.paradigmPvHeader).toBe(`范式路径 PV（${CXMT_DEFAULT_INPUTS.unit_flow}）`);
    expect(Object.isFrozen(s)).toBe(true);
  });

  it("display.capitalStructure 的币种/单位/期间/折现惯例展示串来自 context 字段", () => {
    const r = defaultResult();
    const ctx = r.workbenchContext;
    const c = r.workbenchDisplay.capitalStructure;
    expect(c.currencyAndUnits).toBe(`${ctx.currency} · ${ctx.unitFlow} / ${ctx.unitPerShare}`);
    expect(c.periods).toBe(ctx.periods.join("、"));
    expect(c.discountConvention).toContain(ctx.discountConvention);
    expect(c.netDebt).toContain(ctx.unitFlow);
    expect(c.shares).toContain(ctx.unitShares);
    expect(c.currentPrice).toContain(ctx.unitPerShare);
  });
});
