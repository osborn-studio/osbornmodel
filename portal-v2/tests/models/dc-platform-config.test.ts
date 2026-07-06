import { describe, expect, it } from "vitest";
import { PRESET_JAPAN } from "@/lib/dc/dcPlatformModel";
import { SEED_CONFIG, configFromPreset, clonePresetPhases, clonePhases } from "@/lib/models/dc-platform/config";

describe("dc-platform config (golden — must match pre-refactor DcPlatformStudio.tsx 行为)", () => {
  it("SEED_CONFIG 取自 PRESET_JAPAN 的标量字段", () => {
    expect(SEED_CONFIG.pricePerKwMonth).toBe(PRESET_JAPAN.pricePerKwMonth);
    expect(SEED_CONFIG.exitEvEbitda).toBe(PRESET_JAPAN.exitEvEbitda);
    expect(SEED_CONFIG.ltvOnCapex).toBe(PRESET_JAPAN.ltvOnCapex);
    expect(SEED_CONFIG.interestRate).toBe(PRESET_JAPAN.interestRate);
    expect(SEED_CONFIG.rampMonths).toBe(PRESET_JAPAN.rampMonths);
    expect(SEED_CONFIG.holdYearsAfterStab).toBe(PRESET_JAPAN.holdYearsAfterStab);
  });

  it("configFromPreset('japan') 返回与 SEED_CONFIG 相同形状的值", () => {
    const cfg = configFromPreset("japan");
    expect(cfg.pricePerKwMonth).toBe(160);
    expect(cfg.exitEvEbitda).toBe(12);
    expect(cfg.ltvOnCapex).toBe(0.5776);
    expect(cfg.interestRate).toBe(0.02);
    expect(cfg.rampMonths).toBe(30);
    expect(cfg.holdYearsAfterStab).toBe(3);
  });

  it("configFromPreset('nonexistent-key') 回退到 PRESET_JAPAN（等价于 SEED_CONFIG 形状）", () => {
    const cfg = configFromPreset("nonexistent-key");
    expect(cfg).toEqual(SEED_CONFIG);
  });

  it("clonePhases() 返回新数组（非 PRESET_JAPAN.phases 引用），内容相等", () => {
    const cloned = clonePhases();
    expect(cloned).not.toBe(PRESET_JAPAN.phases);
    expect(cloned).toEqual(PRESET_JAPAN.phases);
  });

  it("clonePresetPhases('japan') 返回深拷贝的 phases", () => {
    const cloned = clonePresetPhases("japan");
    expect(cloned).not.toBe(PRESET_JAPAN.phases);
    expect(cloned).toEqual(PRESET_JAPAN.phases);
  });
});
