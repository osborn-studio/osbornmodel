import type { Inputs } from "../../types";

/**
 * 通用估值核心的输入校验（0.10.0，不依赖 zod / 模型 schema 的独立纯函数版本，
 * 供 compute 前置调用，也可被 API 层单独复用）。
 * 返回错误消息列表；空数组 = 通过。
 */

/** statement 模式 FCFF 勾稽一致性容差（¥亿）：|EBIT×(1−t)+D&A−CapEx−ΔWC−FCFF| 上限。 */
export const STATEMENT_FCFF_CONSISTENCY_TOLERANCE = 0.05;

/** 期初资产负债表配平容差：期初资产 − 期初（债务 + 权益）的绝对值上限。 */
export const OPENING_BALANCE_TOLERANCE = 1e-6;

/** 通用数值序列解析（text-series 字段的服务端解析，逗号/分号分隔，全角兼容）。 */
export function parseNumericSeries(
  raw: unknown,
  label: string,
  options: { minLength: number; maxLength: number },
): { ok: true; values: number[] } | { ok: false; error: string } {
  if (typeof raw !== "string" || raw.trim() === "") {
    return { ok: false, error: `${label} 必须是以逗号或分号分隔的数值序列` };
  }
  const parts = raw.split(/[,;，；]/).map((s) => s.trim()).filter((s) => s.length > 0);
  if (parts.length < options.minLength || parts.length > options.maxLength) {
    return { ok: false, error: `${label} 序列长度必须在 ${options.minLength}–${options.maxLength} 期` };
  }
  const values: number[] = [];
  for (const part of parts) {
    const value = Number(part);
    if (!Number.isFinite(value)) {
      return { ok: false, error: `${label} 序列包含非有限数值：${part}` };
    }
    values.push(value);
  }
  return { ok: true, values };
}

/** 兼容入口：statementFcff 序列解析（3–15 期）。 */
export function parseFcffSeries(raw: unknown): { ok: true; values: number[] } | { ok: false; error: string } {
  return parseNumericSeries(raw, "statementFcff", { minLength: 3, maxLength: 15 });
}

export function validateValuationModelCore(inputs: Inputs): string[] {
  const errors: string[] = [];
  const num = (key: string): number | undefined => {
    const value = Number(inputs[key]);
    if (!Number.isFinite(value)) {
      errors.push(`${key} 必须是有限数值`);
      return undefined;
    }
    return value;
  };

  const mode = inputs.mode ?? "assumption";
  if (mode !== "assumption" && mode !== "statement") {
    errors.push("mode 必须是 assumption 或 statement");
  }

  const wacc = num("wacc");
  const g = num("terminalGrowth");
  const shares = num("shares");
  const netDebt = num("netDebt");
  const openingCash = num("openingCash");
  const baseYear = num("baseYear");
  const openingPpe = num("openingPpe");
  const openingWc = num("openingWorkingCapital");
  const openingEquity = num("openingEquity");

  if (wacc !== undefined && g !== undefined && !(wacc > g)) {
    errors.push("WACC 必须大于永续增长率 g");
  }
  if (wacc !== undefined && (wacc <= 0 || wacc > 0.5)) {
    errors.push("WACC 必须位于 (0, 50%]");
  }
  if (g !== undefined && (g < -0.1 || g > 0.1)) {
    errors.push("永续增长率必须位于 [-10%, 10%]");
  }
  if (shares !== undefined && shares <= 0) {
    errors.push("总股本必须为正数");
  }
  if (baseYear !== undefined && !Number.isInteger(baseYear)) {
    errors.push("预测起始年必须是整数");
  }

  // ── 期初资产负债表：必须配平（fail-closed），否则三表 roll-forward 无从成立 ──
  if (
    openingCash !== undefined && openingPpe !== undefined && openingWc !== undefined &&
    netDebt !== undefined && openingEquity !== undefined
  ) {
    const debt0 = netDebt + openingCash; // 净债务口径反推有息债务
    const residual = (openingCash + openingPpe + openingWc) - (debt0 + openingEquity);
    if (Math.abs(residual) > OPENING_BALANCE_TOLERANCE) {
      errors.push(
        `期初资产负债表不配平：期初资产（现金 ${openingCash} + PP&E ${openingPpe} + 营运资本 ${openingWc}）− ` +
        `期初债务与权益（债务 ${debt0} + 权益 ${openingEquity}）= ${residual.toFixed(6)}，超出容差 ${OPENING_BALANCE_TOLERANCE}`,
      );
    }
  }

  if (mode === "assumption") {
    const years = num("forecastYears");
    if (years !== undefined && (years < 3 || years > 15 || !Number.isInteger(years))) {
      errors.push("预测年数必须是 3–15 的整数");
    }
    num("baseRevenue");
    num("revenueGrowth");
    num("grossMargin");
    num("opexRatio");
    num("taxRate");
    num("daRatio");
    num("capexRatio");
    num("wcRatio");
  } else if (mode === "statement") {
    const parse = (key: string) => parseNumericSeries(inputs[key], key, { minLength: 3, maxLength: 15 });
    const fcff = parse("statementFcff");
    const revenue = parse("statementRevenue");
    const ebit = parse("statementEbit");
    const da = parse("statementDa");
    const capex = parse("statementCapex");
    const deltaWc = parse("statementDeltaWc");
    if (!fcff.ok) errors.push(fcff.error);
    if (!revenue.ok) errors.push(revenue.error);
    if (!ebit.ok) errors.push(ebit.error);
    if (!da.ok) errors.push(da.error);
    if (!capex.ok) errors.push(capex.error);
    if (!deltaWc.ok) errors.push(deltaWc.error);
    if (fcff.ok && revenue.ok && ebit.ok && da.ok && capex.ok && deltaWc.ok) {
      if (
        new Set([fcff.values.length, revenue.values.length, ebit.values.length, da.values.length, capex.values.length, deltaWc.values.length]).size !== 1
      ) {
        errors.push("statement 模式的六个报表序列（FCFF/收入/EBIT/D&A/CapEx/ΔWC）期数必须一致");
      } else {
        const tax = Number(inputs.taxRate);
        for (let i = 0; i < fcff.values.length; i += 1) {
          const derived = ebit.values[i] * (1 - tax) + da.values[i] - capex.values[i] - deltaWc.values[i];
          if (Math.abs(derived - fcff.values[i]) > STATEMENT_FCFF_CONSISTENCY_TOLERANCE) {
            errors.push(
              `statement 序列勾稽不一致：第 ${i + 1} 期 EBIT×(1−税率)+D&A−CapEx−ΔWC = ${derived.toFixed(4)}，` +
              `与提交的 FCFF ${fcff.values[i]} 偏差超过容差 ${STATEMENT_FCFF_CONSISTENCY_TOLERANCE}`,
            );
          }
        }
      }
    }
  }

  return errors;
}
