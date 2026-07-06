/* 数据中心平台（DC Platform）标量配置 + 预设转换函数（从 components/DcPlatformStudio.tsx 逐字提取，数值/逻辑不变）。 */

import { PRESET_JAPAN, PRESETS, type DcPhase } from "@/lib/dc/dcPlatformModel";

/* 标量配置覆盖（取自 PRESET_JAPAN）。 */
export interface ScalarConfig {
  pricePerKwMonth: number;
  exitEvEbitda: number;
  ltvOnCapex: number;
  interestRate: number;
  rampMonths: number;
  holdYearsAfterStab: number;
}

export const SEED_CONFIG: ScalarConfig = {
  pricePerKwMonth: PRESET_JAPAN.pricePerKwMonth,
  exitEvEbitda: PRESET_JAPAN.exitEvEbitda,
  ltvOnCapex: PRESET_JAPAN.ltvOnCapex,
  interestRate: PRESET_JAPAN.interestRate,
  rampMonths: PRESET_JAPAN.rampMonths,
  holdYearsAfterStab: PRESET_JAPAN.holdYearsAfterStab,
};

/* 从指定预设读取标量配置（缺失字段回退到现有值）。 */
export function configFromPreset(key: string, fallback: ScalarConfig = SEED_CONFIG): ScalarConfig {
  const p: any = (PRESETS as any)[key] ?? PRESET_JAPAN;
  return {
    pricePerKwMonth: p.pricePerKwMonth ?? fallback.pricePerKwMonth,
    exitEvEbitda: p.exitEvEbitda ?? fallback.exitEvEbitda,
    ltvOnCapex: p.ltvOnCapex ?? fallback.ltvOnCapex,
    interestRate: p.interestRate ?? fallback.interestRate,
    rampMonths: p.rampMonths ?? fallback.rampMonths,
    holdYearsAfterStab: p.holdYearsAfterStab ?? fallback.holdYearsAfterStab,
  };
}

/* 深拷贝预设的 phases（绝不改动 PRESETS）。 */
export const clonePresetPhases = (key: string): DcPhase[] =>
  structuredClone(((PRESETS as any)[key] ?? PRESET_JAPAN).phases) as DcPhase[];

export const clonePhases = (): DcPhase[] => PRESET_JAPAN.phases.map((p) => ({ ...p }));
