// WP-23（0.10.0）：valuation-model-core 审计层测试。
// 核心不变量：
//  1. 审计层零重算——registry（带审计层）与直算 compute 的版本化字段
//     （outputs/cashflow/cashflowSeries/sensitivity/schedules/waterfall/warnings）
//     逐位一致，只有 additive 审计字段（checks/structuredWarnings/sources）；
//  2. engineArtifactDigest 与活文件重算一致（0.10.0 active release；审计层在
//     发布闭包之外，但 schedules/sensitivity 已是 compute 版本化输出）；
//  3. 审计 envelope 通过 playground 契约 schema（assumption / statement 两种模式）；
//  4. 分层 checks 覆盖 source/engine/run 三层，含三表配平/现金桥/期初配平与
//     statement 勾稽校验；来源工作簿告警非阻断。

import { describe, expect, it } from "vitest";
import {
  computeValuationModelCore,
  VALUATION_MODEL_CORE_DEFAULTS,
} from "@/lib/engine/models/valuation-model-core";
import {
  attachCoreAudit,
  buildCoreAudit,
  crossValidateCoreInputs,
  type CoreComputeResult,
} from "@/lib/engine/models/valuation-model-core/audit";
import { getModel } from "@/lib/engine/registry";
import type { ModelDefinition } from "@/lib/engine/types";
import { getActiveRelease } from "@/lib/engine/versions";
import { toValuationRunResult } from "@/lib/playground/audit-envelope";
import { ValuationRunResultSchema } from "@/lib/playground/types";
import { digestModel } from "./support/engineDigest";

const statementInputs = {
  ...VALUATION_MODEL_CORE_DEFAULTS,
  mode: "statement",
};

function registryResult(inputs: typeof VALUATION_MODEL_CORE_DEFAULTS): CoreComputeResult {
  const model = getModel("valuation-model-core")!;
  return model.compute(inputs) as unknown as CoreComputeResult;
}

describe("WP-23 审计层 — 0.10.0 版本化结果零重算", () => {
  it("registry（带审计层）与直算 compute 的全部版本化字段逐位一致", () => {
    for (const vec of [VALUATION_MODEL_CORE_DEFAULTS, statementInputs]) {
      const direct = computeValuationModelCore({ ...vec });
      const wrapped = registryResult({ ...vec });
      expect(wrapped.outputs).toEqual(direct.outputs);
      expect(wrapped.cashflow).toEqual(direct.cashflow);
      expect(wrapped.cashflowSeries).toEqual(direct.cashflowSeries);
      expect(wrapped.sensitivity).toEqual(direct.sensitivity);
      expect(wrapped.schedules).toEqual(direct.schedules);
      expect(wrapped.waterfall).toEqual(direct.waterfall);
      expect(wrapped.warnings).toEqual(direct.warnings);
      expect(wrapped.sensitivityGrid).toEqual(direct.sensitivity[0]);
      // additive 字段存在且为数组。
      expect(Array.isArray(wrapped.checks)).toBe(true);
      expect(Array.isArray(wrapped.structuredWarnings)).toBe(true);
      expect(Array.isArray(wrapped.sources)).toBe(true);
    }
  });

  it("engineArtifactDigest 与活文件重算一致（0.10.0 active release；审计层不进入闭包）", async () => {
    const live = await digestModel("valuation-model-core");
    expect(live).toBe(getActiveRelease("valuation-model-core")!.engineArtifactDigest);
  });
});

describe("WP-23 审计层 — 分层 checks", () => {
  const result = registryResult({ ...VALUATION_MODEL_CORE_DEFAULTS });

  it("覆盖 source/engine/run 三层，全部阻断校验通过", () => {
    expect(new Set(result.checks.map((c) => c.scope))).toEqual(new Set(["source", "engine", "run"]));
    for (const check of result.checks.filter((c) => c.blocking)) {
      expect(check.status, check.id).toBe("pass");
    }
  });

  it("三表配平 / 现金桥 / 期初配平观测值为 0（资产侧与负债权益侧独立累计）", () => {
    const bs = result.checks.find((c) => c.id === "engine.balance_sheet_delta")!;
    const cb = result.checks.find((c) => c.id === "engine.cash_bridge_delta")!;
    const ob = result.checks.find((c) => c.id === "engine.opening_balance")!;
    // toBe(0) 区分 +0/-0（轧差可能产生 -0），用 === 语义钉住零偏差。
    expect(bs.observed === 0).toBe(true);
    expect(cb.observed === 0).toBe(true);
    expect(ob.observed === 0).toBe(true);
    expect(bs.blocking && cb.blocking && ob.blocking).toBe(true);
  });

  it("来源工作簿资产负债表校验未通过：非阻断 warning，必须披露", () => {
    const source = result.checks.find((c) => c.id === "source.workbook_balance_check_failed")!;
    expect(source.blocking).toBe(false);
    expect(source.status).toBe("fail");
    expect(source.severity).toBe("warning");
    expect(result.structuredWarnings.map((w) => w.code)).toContain("SOURCE_WORKBOOK_BALANCE_CHECK");
    expect(result.sources.map((s) => s.id)).toContain("valuation-workbench-seven-sheet");
  });

  it("statement 模式：六序列勾稽校验通过（三表已交付，无 scope-limited 限制）；assumption 模式无该校验", () => {
    const statement = registryResult({ ...statementInputs });
    const consistency = statement.checks.find((c) => c.id === "run.statement_fcff_consistency")!;
    expect(consistency.status).toBe("pass");
    expect(consistency.blocking).toBe(true);
    expect(statement.structuredWarnings.map((w) => w.code)).not.toContain("STATEMENT_MODE_SCOPE_LIMITED");
    // statement 模式同样交付完整三表（含经营科目）。
    expect(statement.schedules.income.every((row) => row.revenue !== undefined)).toBe(true);
    expect(statement.schedules.balance).toHaveLength(5);
    expect(statement.schedules.cashFlow).toHaveLength(5);
    expect(result.checks.find((c) => c.id === "run.statement_fcff_consistency")).toBeUndefined();
  });

  it("高终值占比触发非阻断集中度告警", () => {
    // 默认向量终值占比 ~ 高（g=2.5%, wacc=10%）：校验存在且为 warning 级。
    const term = result.checks.find((c) => c.id === "run.terminal_share_concentration")!;
    expect(term.blocking).toBe(false);
    expect(typeof term.observed).toBe("number");
  });
});

describe("WP-23 审计层 — playground envelope（两种模式）", () => {
  const model = getModel("valuation-model-core")!;
  const release = getActiveRelease("valuation-model-core")!;
  const version = {
    skillVersion: "0.1.0",
    engineVersion: release.version,
    inputSchemaVersion: release.inputSchemaVersion,
    outputSchemaVersion: release.outputSchemaVersion,
    sourceModelVersion: "valuation_model.xlsx",
    releaseDigest: release.engineArtifactDigest,
  };

  for (const [name, vec] of [["assumption", VALUATION_MODEL_CORE_DEFAULTS], ["statement", statementInputs]] as const) {
    it(`${name} 模式产出 schema 合法的 ValuationRunResult，摘要数值引用引擎输出`, () => {
      const result = registryResult({ ...vec });
      const envelope = toValuationRunResult({
        runId: "test-run",
        model,
        result: result as unknown as Parameters<typeof toValuationRunResult>[0]["result"],
        version,
        context: { entityId: "valuation-model-core", currency: model.currency, unit: `${model.currency}/share` },
        extraChecks: result.checks,
        sources: result.sources.map((s) => ({ id: s.id, title: s.title, locator: s.locator, accessScope: s.accessScope })),
      });
      expect(() => ValuationRunResultSchema.parse(envelope)).not.toThrow();
      expect(envelope.status).toBe("succeeded");
      expect(envelope.summary.enterpriseValue).toBe(result.outputs.enterpriseValue);
      expect(envelope.summary.equityValue).toBe(result.outputs.equityValue);
      expect(envelope.summary.valuePerShare).toBe(result.outputs.perShare);
      expect(envelope.summary.currency).toBe("CNY");
      expect(envelope.summary.unit).toBe("CNY/share");
      expect(envelope.checks).toEqual(expect.arrayContaining(result.checks));
    });
  }
});

describe("WP-23 跨字段校验（typed error codes）", () => {
  it("WACC ≤ g → WACC_NOT_GREATER_THAN_G", () => {
    const v = crossValidateCoreInputs({ ...VALUATION_MODEL_CORE_DEFAULTS, wacc: 0.02, terminalGrowth: 0.025 });
    expect(v.some((x) => x.code === "WACC_NOT_GREATER_THAN_G")).toBe(true);
  });

  it("shares ≤ 0 → SHARES_NOT_POSITIVE", () => {
    const v = crossValidateCoreInputs({ ...VALUATION_MODEL_CORE_DEFAULTS, shares: 0 });
    expect(v.some((x) => x.code === "SHARES_NOT_POSITIVE")).toBe(true);
  });

  it("statement 序列非法 / 勾稽不一致 → INPUT_INVALID", () => {
    const v = crossValidateCoreInputs({ ...statementInputs, statementFcff: "1, 2" });
    expect(v.some((x) => x.key === "statementFcff" && x.code === "INPUT_INVALID")).toBe(true);
    const inconsistent = crossValidateCoreInputs({
      ...statementInputs,
      statementFcff: "164; 179; 194; 209; 999",
    });
    expect(inconsistent.some((x) => x.key === "statementFcff" && x.code === "INPUT_INVALID")).toBe(true);
  });

  it("默认向量通过（空违规，两种模式）", () => {
    expect(crossValidateCoreInputs({ ...VALUATION_MODEL_CORE_DEFAULTS })).toEqual([]);
    expect(crossValidateCoreInputs({ ...statementInputs })).toEqual([]);
  });
});

describe("attachCoreAudit — 组装边界", () => {
  it("不改变模型元数据（inputs/outputs/id），仅包装 compute", () => {
    const wrapped = attachCoreAudit({
      ...getModel("valuation-model-core")!,
      compute: computeValuationModelCore as unknown as ModelDefinition["compute"],
    });
    expect(wrapped.id).toBe("valuation-model-core");
    expect(wrapped.inputs).toEqual(getModel("valuation-model-core")!.inputs);
    expect(wrapped.outputs).toEqual(getModel("valuation-model-core")!.outputs);
  });

  it("buildCoreAudit 不重算：观测值全部来自 result.outputs", () => {
    const direct = computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS });
    const audit = buildCoreAudit({ ...VALUATION_MODEL_CORE_DEFAULTS }, direct as unknown as Parameters<typeof buildCoreAudit>[1]);
    expect(audit.checks.find((c) => c.id === "engine.balance_sheet_delta")!.observed).toBe(direct.outputs.balanceSheetDelta);
    expect(audit.checks.find((c) => c.id === "engine.cash_bridge_delta")!.observed).toBe(direct.outputs.cashBridgeDelta);
    expect(audit.checks.find((c) => c.id === "engine.opening_balance")!.observed).toBe(direct.outputs.openingBalanceDelta);
  });
});
