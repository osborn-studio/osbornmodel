/**
 * WP-11：ComputeResult → ValuationRunResult 适配器（规格 §5.4，ADR-VS-004）。
 *
 * 零数值漂移：outputs / sensitivity 数值原样引用既有 ComputeResult 的数字，
 * 不做任何重算、舍入或单位换算。BLTH 等现有黄金值必须逐位保持一致
 * （tests/playground/audit-envelope.test.ts 用 `===` 断言同一性）。
 *
 * 本模块不包含任何估值公式；check 生成只做有限性与形状校验。
 */
import type { ComputeResult, ModelDefinition } from "@/lib/engine/types";
import type {
  AuditCheck,
  RunContext,
  SensitivityGrid,
  SourceReference,
  ValuationRunResult,
  VersionTuple,
  Warning,
} from "./types";

export interface ToValuationRunResultInput {
  runId: string;
  model: ModelDefinition;
  result: ComputeResult;
  version: VersionTuple;
  context?: RunContext;
  /** 调用方（模型自身）补充的 checks；adapter 不改写其 scope/severity。 */
  extraChecks?: AuditCheck[];
  sources?: SourceReference[];
}

// WP-23：同一摘要字段在不同模型的 output key 命名不同（blth-dcf 用 snake_case，
// valuation-model-core 用 camelCase）；按候选 key 顺序取第一个有限数值，零换算。
const SUMMARY_KEYS: readonly {
  summaryKey: "enterpriseValue" | "equityValue" | "valuePerShare";
  outputKeys: readonly string[];
}[] = [
  { summaryKey: "enterpriseValue", outputKeys: ["ev", "enterpriseValue"] },
  { summaryKey: "equityValue", outputKeys: ["equity_value", "equityValue"] },
  { summaryKey: "valuePerShare", outputKeys: ["per_share", "perShare"] },
];

function finiteOutputsCheck(result: ComputeResult): AuditCheck {
  const nonFinite = Object.entries(result.outputs).filter(
    ([, value]) => typeof value !== "number" || !Number.isFinite(value),
  );
  return {
    id: "run.finite_outputs",
    scope: "run",
    severity: "error",
    status: nonFinite.length === 0 ? "pass" : "fail",
    observed: nonFinite.length,
    expected: 0,
    message:
      nonFinite.length === 0
        ? "全部输出为有限数"
        : `存在非有限输出: ${nonFinite.map(([key]) => key).join(", ")}`,
    blocking: true,
  };
}

function toWarnings(result: ComputeResult): Warning[] {
  return (result.warnings ?? []).map((message) => ({
    code: "MODEL_WARNING",
    message,
  }));
}

/** engine SensitivityGrid 与 playground SensitivityGrid 形状兼容；metric 字段不进入 envelope。 */
function toSensitivity(result: ComputeResult): SensitivityGrid[] {
  return result.sensitivity.map((grid) => ({
    title: grid.title,
    rowLabel: grid.rowLabel,
    colLabel: grid.colLabel,
    rows: grid.rows,
    cols: grid.cols,
    values: grid.values,
    ...(grid.rowFormat !== undefined ? { rowFormat: grid.rowFormat } : {}),
    ...(grid.colFormat !== undefined ? { colFormat: grid.colFormat } : {}),
  }));
}

/**
 * 现有 ComputeResult → ValuationRunResult。返回的 status 只有两种：
 * - `succeeded`：全部 run-scope blocking checks 通过；
 * - `blocked`：计算已正确执行，但 blocking check（默认仅 run.finite_outputs）未通过。
 */
export function toValuationRunResult(input: ToValuationRunResultInput): ValuationRunResult {
  const { model, result } = input;
  const checks = [finiteOutputsCheck(result), ...(input.extraChecks ?? [])];
  const blocked = checks.some((check) => check.blocking && check.status === "fail");

  const summary: ValuationRunResult["summary"] = { currency: model.currency, unit: model.currency };
  for (const { summaryKey, outputKeys } of SUMMARY_KEYS) {
    for (const outputKey of outputKeys) {
      const value = result.outputs[outputKey];
      if (typeof value === "number" && Number.isFinite(value)) {
        summary[summaryKey] = value;
        break;
      }
    }
  }
  if (typeof summary.valuePerShare === "number") {
    summary.unit = `${model.currency}/share`;
  }

  return {
    resultKind: "valuation",
    runId: input.runId,
    status: blocked ? "blocked" : "succeeded",
    version: input.version,
    context: input.context ?? {},
    summary,
    outputs: result.outputs,
    forecast: result.cashflow.map((row) => ({ ...row }) as Record<string, number | string>),
    sensitivity: toSensitivity(result),
    checks,
    warnings: toWarnings(result),
    sources: input.sources ?? [],
  };
}
