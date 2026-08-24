import { describe, expect, it } from "vitest";
import { computeBlthDcf } from "@/lib/engine/models/blth-dcf/compute";
import { BLTH_DEFAULTS } from "@/lib/engine/models/blth-dcf/defaults";
import { blthDcf } from "@/lib/engine/models/blth-dcf/definition";
import { getActiveRelease } from "@/lib/engine/versions";
import { toValuationRunResult } from "@/lib/playground/audit-envelope";
import { ValuationRunResultSchema } from "@/lib/playground/types";

const release = getActiveRelease("blth-dcf")!;
const version = {
  skillVersion: "0.1.0",
  engineVersion: release.version,
  inputSchemaVersion: release.inputSchemaVersion,
  outputSchemaVersion: release.outputSchemaVersion,
  sourceModelVersion: "BLTH Excel baseline v6.38",
  releaseDigest: release.engineArtifactDigest,
};

const computed = computeBlthDcf({ ...BLTH_DEFAULTS });

describe("WP-11 ComputeResult → ValuationRunResult adapter (zero numeric drift)", () => {
  const envelope = toValuationRunResult({
    runId: "run-blth-1",
    model: blthDcf,
    result: computed,
    version,
    context: { valuationDate: "2026-08-20", entityId: "blth", currency: "CNY", unit: "CNY/share" },
  });

  it("preserves every BLTH golden output bit-for-bit (=== identity, no drift)", () => {
    for (const [key, value] of Object.entries(computed.outputs)) {
      expect(envelope.outputs[key]).toBe(value);
    }
    expect(Object.keys(envelope.outputs)).toEqual(Object.keys(computed.outputs));
  });

  it("keeps the existing golden anchors: per_share≈57.21, EV≈229.56 (±5% per §J)", () => {
    expect(Math.abs(computed.outputs.per_share - 57.21) / 57.21).toBeLessThanOrEqual(0.05);
    expect(Math.abs(computed.outputs.ev - 229.56) / 229.56).toBeLessThanOrEqual(0.05);
    expect(envelope.summary.valuePerShare).toBe(computed.outputs.per_share);
    expect(envelope.summary.enterpriseValue).toBe(computed.outputs.ev);
    expect(envelope.summary.equityValue).toBe(computed.outputs.equity_value);
  });

  it("carries currency/unit/version/context and validates against the frozen schema", () => {
    expect(envelope.resultKind).toBe("valuation");
    expect(envelope.summary.currency).toBe("CNY");
    expect(envelope.summary.unit).toBe("CNY/share");
    expect(envelope.version).toEqual(version);
    expect(envelope.context.entityId).toBe("blth");
    expect(ValuationRunResultSchema.parse(envelope)).toBeTruthy();
  });

  it("maps sensitivity and cashflow without mutating the source ComputeResult", () => {
    expect(envelope.sensitivity).toHaveLength(computed.sensitivity.length);
    expect(envelope.forecast).toHaveLength(computed.cashflow.length);
    expect(computed.cashflow[0]).not.toBe(envelope.forecast[0]);
  });

  it("maps string warnings into coded Warning records", () => {
    const withWarnings = toValuationRunResult({
      runId: "r", model: blthDcf,
      result: { ...computed, warnings: ["终值占比 94%"] },
      version,
    });
    expect(withWarnings.warnings).toEqual([{ code: "MODEL_WARNING", message: "终值占比 94%" }]);
  });

  it("succeeds when all outputs are finite and includes the run-scope check", () => {
    expect(envelope.status).toBe("succeeded");
    const check = envelope.checks.find((c) => c.id === "run.finite_outputs")!;
    expect(check.scope).toBe("run");
    expect(check.blocking).toBe(true);
    expect(check.status).toBe("pass");
  });

  it("blocks (not fails) when a non-finite output is present — negative", () => {
    const blocked = toValuationRunResult({
      runId: "r", model: blthDcf,
      result: { ...computed, outputs: { ...computed.outputs, per_share: Number.NaN } },
      version,
    });
    expect(blocked.status).toBe("blocked");
    const check = blocked.checks.find((c) => c.id === "run.finite_outputs")!;
    expect(check.status).toBe("fail");
    expect(check.observed).toBeGreaterThan(0);
  });

  it("keeps caller-supplied checks (e.g. source-scope warnings) untouched — ADR-VS-004", () => {
    const sourceCheck = {
      id: "source.template_bs_balance",
      scope: "source" as const,
      severity: "warning" as const,
      status: "fail" as const,
      message: "源模板预测 BS 不平（历史事实）",
      blocking: false,
    };
    const withSource = toValuationRunResult({
      runId: "r", model: blthDcf, result: computed, version, extraChecks: [sourceCheck],
    });
    expect(withSource.checks).toContainEqual(sourceCheck);
    expect(withSource.status).toBe("succeeded"); // source failure must not block
  });
});
