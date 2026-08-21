import type { Inputs } from "../../types";

/**
 * 通用估值核心的输入校验（不依赖 zod / 模型 schema 的独立纯函数版本，
 * 供 compute 前置调用，也可被 API 层单独复用）。
 * 返回错误消息列表；空数组 = 通过。
 */

export function parseFcffSeries(raw: unknown): { ok: true; values: number[] } | { ok: false; error: string } {
  if (typeof raw !== "string" || raw.trim() === "") {
    return { ok: false, error: "statementFcff 必须是以逗号或分号分隔的 FCFF 数值序列" };
  }
  const parts = raw.split(/[,;，；]/).map((s) => s.trim()).filter((s) => s.length > 0);
  if (parts.length < 3 || parts.length > 15) {
    return { ok: false, error: "FCFF 序列长度必须在 3–15 期" };
  }
  const values: number[] = [];
  for (const part of parts) {
    const value = Number(part);
    if (!Number.isFinite(value)) {
      return { ok: false, error: `FCFF 序列包含非有限数值：${part}` };
    }
    values.push(value);
  }
  return { ok: true, values };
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
  num("netDebt");
  num("openingCash");
  const baseYear = num("baseYear");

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
    const series = parseFcffSeries(inputs.statementFcff);
    if (!series.ok) errors.push(series.error);
  }

  return errors;
}
