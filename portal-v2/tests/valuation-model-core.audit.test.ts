// WP-23：valuation-model-core 审计层测试。
// 核心不变量：
//  1. 冻结 0.9.0 数值零漂移——registry（带审计层）与直算 compute 的 outputs/
//     cashflow/sensitivity/warnings 逐位一致，只有 additive 审计字段；
//  2. engineArtifactDigest 不变（审计层在发布闭包之外，tests/support/engineDigest）；
//  3. 审计 envelope 通过 playground 契约 schema（assumption / statement 两种模式）；
//  4. 分层 checks 覆盖 source/engine/run 三层，来源工作簿告警非阻断。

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
import { getActiveRelease } from "@/lib/engine/versions";
import { toValuationRunResult } from "@/lib/playground/audit-envelope";
import { ValuationRunResultSchema } from "@/lib/playground/types";
import { digestModel } from "./support/engineDigest";

const statementInputs = {
  ...VALUATION_MODEL_CORE_DEFAULTS,
  mode: "statement",
  statementFcff: "120; 180; 240; 300; 360",
};

function registryResult(inputs: typeof VALUATION_MODEL_CORE_DEFAULTS): CoreComputeResult {
  const model = getModel("valuation-model-core")!;
  return model.compute(inputs) as CoreComputeResult;
}

describe("WP-23 审计层 — 冻结 0.9.0 数值零漂移", () => {
  it("registry（带审计层）与直算 compute 的全部既有字段逐位一致", () => {
    for (const vec of [VALUATION_MODEL_CORE_DEFAULTS, statementInputs]) {
      const direct = computeValuationModelCore({ ...vec });
      const wrapped = registryResult({ ...vec });
      expect(wrapped.outputs).toEqual(direct.outputs);
      expect(wrapped.cashflow).toEqual(direct.cashflow);
      expect(wrapped.cashflowSeries).toEqual(direct.cashflowSeries);
      expect(wrapped.sensitivity).toEqual(direct.sensitivity);
      expect(wrapped.waterfall).toEqual(direct.waterfall);
      expect(wrapped.warnings).toEqual(direct.warnings);
      // additive 字段存在且为数组。
      expect(Array.isArray(wrapped.checks)).toBe(true);
      expect(Array.isArray(wrapped.structuredWarnings)).toBe(true);
      expect(Array.isArray(wrapped.sources)).toBe(true);
    }
  });

  it("engineArtifactDigest 保持 0.9.0 发布值（审计层不进入冻结闭包）", async () => {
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

  it("三表配平与现金桥校验观测值为 0（构造性配平）", () => {
    const bs = result.checks.find((c) => c.id === "engine.balance_sheet_delta")!;
    const cb = result.checks.find((c) => c.id === "engine.cash_bridge_delta")!;
    expect(bs.observed).toBe(0);
    expect(cb.observed).toBe(0);
    expect(bs.blocking && cb.blocking).toBe(true);
  });

  it("来源工作簿资产负债表校验未通过：非阻断 warning，必须披露", () => {
    const source = result.checks.find((c) => c.id === "source.workbook_balance_check_failed")!;
    expect(source.blocking).toBe(false);
    expect(source.status).toBe("fail");
    expect(source.severity).toBe("warning");
    expect(result.structuredWarnings.map((w) => w.code)).toContain("SOURCE_WORKBOOK_BALANCE_CHECK");
    expect(result.sources.map((s) => s.id)).toContain("valuation-workbench-seven-sheet");
  });

  it("statement 模式披露口径限制；assumption 模式无该限制", () => {
    const statement = registryResult({ ...statementInputs });
    expect(statement.checks.find((c) => c.id === "run.statement_scope_limited")).toBeDefined();
    expect(statement.structuredWarnings.map((w) => w.code)).toContain("STATEMENT_MODE_SCOPE_LIMITED");
    expect(result.checks.find((c) => c.id === "run.statement_scope_limited")).toBeUndefined();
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
        result,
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

  it("statement 序列非法 → INPUT_INVALID", () => {
    const v = crossValidateCoreInputs({ ...statementInputs, statementFcff: "1, 2" });
    expect(v.some((x) => x.key === "statementFcff" && x.code === "INPUT_INVALID")).toBe(true);
  });

  it("默认向量通过（空违规）", () => {
    expect(crossValidateCoreInputs({ ...VALUATION_MODEL_CORE_DEFAULTS })).toEqual([]);
    expect(crossValidateCoreInputs({ ...statementInputs })).toEqual([]);
  });
});

describe("attachCoreAudit — 组装边界", () => {
  it("不改变模型元数据（inputs/outputs/id），仅包装 compute", () => {
    const wrapped = attachCoreAudit({
      ...getModel("valuation-model-core")!,
      compute: computeValuationModelCore,
    });
    expect(wrapped.id).toBe("valuation-model-core");
    expect(wrapped.inputs).toEqual(getModel("valuation-model-core")!.inputs);
    expect(wrapped.outputs).toEqual(getModel("valuation-model-core")!.outputs);
  });

  it("buildCoreAudit 不重算：观测值全部来自 result.outputs", () => {
    const direct = computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS });
    const audit = buildCoreAudit({ ...VALUATION_MODEL_CORE_DEFAULTS }, direct);
    expect(audit.checks.find((c) => c.id === "engine.balance_sheet_delta")!.observed).toBe(direct.outputs.balanceSheetDelta);
    expect(audit.checks.find((c) => c.id === "engine.cash_bridge_delta")!.observed).toBe(direct.outputs.cashBridgeDelta);
  });
});
