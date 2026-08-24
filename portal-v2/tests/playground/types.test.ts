import { describe, expect, it } from "vitest";
import {
  AuditCheckSchema,
  EvidenceRecordSchema,
  RunContextSchema,
  RunResultSchema,
  ValuationRunResultSchema,
  VersionTupleSchema,
  WorkflowRunResultSchema,
  assertNeverResultKind,
  parseRunResult,
  type ValuationRunResult,
  type WorkflowRunResult,
} from "@/lib/playground/types";

const VERSION = {
  skillVersion: "0.2.0",
  engineVersion: "1.0.0",
  inputSchemaVersion: "1.0.0",
  outputSchemaVersion: "1.0.0",
  sourceModelVersion: "BLTH Excel baseline v6.38",
  releaseDigest: "sha256:" + "a".repeat(64),
};

describe("WP-01 VersionTuple schema", () => {
  it("accepts a complete tuple", () => {
    expect(VersionTupleSchema.parse(VERSION)).toEqual(VERSION);
  });
  it.each([
    ["missing engineVersion", { ...VERSION, engineVersion: undefined }],
    ["non-semver skillVersion", { ...VERSION, skillVersion: "latest" }],
    ["non-semver inputSchemaVersion", { ...VERSION, inputSchemaVersion: "1.0" }],
    ["bad digest shape", { ...VERSION, releaseDigest: "abc" }],
  ])("rejects %s", (_name, value) => {
    expect(VersionTupleSchema.safeParse(value).success).toBe(false);
  });
});

describe("WP-01 RunContext schema", () => {
  it("accepts an empty context (all fields optional)", () => {
    expect(RunContextSchema.parse({})).toEqual({});
  });
  it("accepts a Buffett handoff context", () => {
    expect(RunContextSchema.safeParse({
      parentRunId: "20000000-0000-4000-8000-000000000001",
      valuationDate: "2026-08-20",
      entityId: "cxmt",
      currency: "CNY",
      unit: "CNY/share",
    }).success).toBe(true);
  });
  it.each([
    ["non-uuid parentRunId", { parentRunId: "not-a-uuid" }],
    ["malformed valuationDate", { valuationDate: "2026-13-40" }],
    ["impossible calendar date", { valuationDate: "2026-02-30" }],
    ["non-ISO date", { valuationDate: "20/08/2026" }],
    ["non-ISO currency", { currency: "人民币" }],
  ])("rejects %s", (_name, value) => {
    expect(RunContextSchema.safeParse(value).success).toBe(false);
  });
});

describe("WP-01 AuditCheck schema (scope layering, ADR-VS-004)", () => {
  const base = {
    id: "engine.bs_balance",
    scope: "engine",
    severity: "error",
    status: "fail",
    observed: 1.5,
    expected: 0,
    tolerance: 1e-6,
    message: "资产 ≠ 负债 + 权益",
    blocking: true,
  };
  it("accepts a complete check", () => {
    expect(AuditCheckSchema.parse(base)).toEqual(base);
  });
  it.each([
    ["unknown scope", { ...base, scope: "template" }],
    ["unknown status", { ...base, status: "skipped" }],
    ["unknown severity", { ...base, severity: "fatal" }],
    ["missing blocking", { ...base, blocking: undefined }],
    ["negative tolerance", { ...base, tolerance: -1 }],
    ["empty message", { ...base, message: "" }],
  ])("rejects %s", (_name, value) => {
    expect(AuditCheckSchema.safeParse(value).success).toBe(false);
  });
});

describe("WP-01 EvidenceRecord schema", () => {
  const base = {
    id: "ev-001",
    claim: "长鑫 2025 营收",
    value: 100,
    unit: "亿元",
    currency: "CNY",
    period: "FY2025",
    entityScope: "cxmt",
    epistemicStatus: "fact",
    sourceId: "cxmt-v74",
    sourceChecksum: "sha256:" + "0".repeat(64),
    accessedAt: "2026-08-19",
    confidence: "high",
  };
  it("accepts a complete evidence record", () => {
    expect(EvidenceRecordSchema.parse(base)).toEqual(base);
  });
  it.each([
    ["unknown epistemic status", { ...base, epistemicStatus: "truth" }],
    ["unknown confidence", { ...base, confidence: "certain" }],
    ["missing entityScope", { ...base, entityScope: undefined }],
    ["missing sourceId", { ...base, sourceId: undefined }],
    ["object value", { ...base, value: { a: 1 } }],
  ])("rejects %s", (_name, value) => {
    expect(EvidenceRecordSchema.safeParse(value).success).toBe(false);
  });
});

function valuationResult(): ValuationRunResult {
  return {
    resultKind: "valuation",
    runId: "run-1",
    status: "succeeded",
    version: VERSION,
    context: { currency: "CNY" },
    summary: { valuePerShare: 57.21, currency: "CNY", unit: "CNY/share" },
    outputs: { per_share: 57.21 },
    forecast: [{ year: 2026 }],
    sensitivity: [],
    checks: [],
    warnings: [],
    sources: [],
  };
}

function workflowResult(): WorkflowRunResult {
  return {
    resultKind: "workflow-state",
    runId: "run-2",
    revision: 3,
    version: VERSION,
    phase: "P2",
    gates: [{ gate: "G2", status: "pass", items: [] }],
    evidence: [],
    recommendedSkillIds: ["equity.cxmt-double-band"],
    childRunIds: [],
    blockers: [],
  };
}

describe("WP-01 result envelope discriminated union", () => {
  it("parses valuation and workflow results", () => {
    expect(RunResultSchema.parse(valuationResult()).resultKind).toBe("valuation");
    expect(RunResultSchema.parse(workflowResult()).resultKind).toBe("workflow-state");
  });
  it("rejects unknown resultKind at runtime", () => {
    expect(() => parseRunResult({ ...valuationResult(), resultKind: "report" })).toThrow();
  });
  it("rejects cross-kind shape mixing", () => {
    expect(ValuationRunResultSchema.safeParse(workflowResult()).success).toBe(false);
    expect(WorkflowRunResultSchema.safeParse(valuationResult()).success).toBe(false);
  });
  it("fails closed at compile time on unknown resultKind (exhaustive never guard)", () => {
    // 编译期穷尽：任何新增未联合的 resultKind 都无法通过该 switch。
    const result = workflowResult() as ValuationRunResult | WorkflowRunResult;
    switch (result.resultKind) {
      case "valuation":
      case "workflow-state":
        expect(result.runId).toBe("run-2");
        break;
      default:
        assertNeverResultKind(result);
    }
  });
  it.each([
    ["negative revision", { ...workflowResult(), revision: -1 }],
    ["unknown phase", { ...workflowResult(), phase: "P6" }],
    ["unknown gate", () => ({ ...workflowResult(), gates: [{ gate: "G1", status: "pass", items: [] }] })],
    ["blocked+failed is a valid status but typo is not", { ...valuationResult(), status: "ok" }],
    ["missing summary currency", () => ({ ...valuationResult(), summary: { unit: "x" } })],
  ])("rejects workflow/valuation %s", (_name, value) => {
    const candidate = typeof value === "function" ? value() : value;
    expect(RunResultSchema.safeParse(candidate).success).toBe(false);
  });
});
