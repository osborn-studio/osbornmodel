import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { FinanceNavigation } from "@/components/FinanceNavigation";
import { FINANCE_CAPABILITIES, FINANCE_WORKBENCHES, financeCapabilityRoute } from "@/lib/playground/registry";
import { HUB_ROUTE } from "@/lib/hub-routes";
import { APP_RUNTIME } from "@/lib/app-runtime";
import { TrialRunSchema, type TrialRun } from "@/lib/playground/trial-contract";
const digest = "a".repeat(64);
const id = "11111111-1111-4111-8111-111111111111";
export function trial(): TrialRun {
  return {
    schemaVersion: "1.0.0", skillId: "equity.trading-comps",
    version: { skillVersion: "1.0.0", engineVersion: "1.0.0", inputSchemaVersion: "1.0.0", outputSchemaVersion: "1.0.0", releaseDigest: digest },
    adapter: { version: "1.0.0", digest }, sourceProvenance: [{ id: "release", title: "Fixed source" }],
    runId: id, memberId: id, idempotencyKey: "trial-1", inputDigest: digest,
    startedAt: "2026-09-05T00:00:00.000Z", completedAt: "2026-09-05T00:00:01.000Z", durationMs: 1000,
    mode: "sample", data: { mode: "synthetic", asOf: "2026-09-05", currency: "USD", unit: "million", periods: ["FY2025"], sources: [{ id: "sample", title: "Synthetic facts" }], gaps: [] },
    generator: { kind: "deterministic", implementation: "comps", digest },
    outcome: { status: "succeeded", artifactIds: ["output.json"] }, exports: [], feedback: [],
  };
}
describe("F0 finance contract", () => {
  it("validates deterministic sample and separately described LLM upload/live runs", () => {
    expect(TrialRunSchema.parse(trial()).mode).toBe("sample");
    for (const [mode, dataMode] of [["upload", "user-provided"], ["live", "public-sources"]] as const) {
      const run = trial(); run.mode = mode; run.data.mode = dataMode;
      run.generator = { kind: "llm", provider: "test", model: "fixed", promptVersion: "1", promptDigest: digest, originalArtifactId: "original" };
      expect(TrialRunSchema.safeParse(run).success).toBe(true);
    }
  });
  it("rejects missing provenance, false mode, invented timing and unbound events", () => {
    for (const change of [
      { version: undefined }, { adapter: { version: "1" } }, { skillId: "unknown" }, { mode: "llm" }, { mode: "live" },
      { durationMs: 999 }, { completedAt: "2026-09-04T00:00:00.000Z" },
      { data: { ...trial().data, sources: [] } }, { generator: { kind: "llm", model: "x" } },
      { exports: [{ eventId: id, runId: "22222222-2222-4222-8222-222222222222", actorId: id, occurredAt: "2026-09-06T00:00:00.000Z", payload: { kind: "export", format: "json" } }] },
    ]) expect(TrialRunSchema.safeParse({ ...trial(), ...change }).success).toBe(false);
  });
  it("represents visible blocked, failed and cancelled outcomes without inventing facts", () => {
    for (const status of ["blocked", "failed", "cancelled"] as const) {
      const run = trial(); run.data.asOf = null; run.data.gaps = ["Missing opening balances"];
      run.outcome = { status, code: "MISSING_DATA", message: "Opening balances required" };
      expect(TrialRunSchema.safeParse(run).success).toBe(true);
    }
  });
});
describe("F0 catalog-route-card parity", () => {
  it("groups ten capabilities into four workbenches and one tool", () => {
    expect(FINANCE_CAPABILITIES).toHaveLength(10);
    expect(new Set(FINANCE_CAPABILITIES.map(c => c.skillId)).size).toBe(10);
    expect(FINANCE_WORKBENCHES.filter(w => w.kind === "workbench")).toHaveLength(4);
    expect(FINANCE_WORKBENCHES.filter(w => w.kind === "tool")).toHaveLength(1);
    const html = renderToStaticMarkup(<FinanceNavigation />);
    for (const capability of FINANCE_CAPABILITIES) {
      // First skill of each group is also the group's direct landing destination.
      const first=FINANCE_CAPABILITIES.find(c=>c.workbench===capability.workbench)?.skillId===capability.skillId;
      expect(html.split(capability.skillId)).toHaveLength(first?4:3);
      expect(html).toContain(`href="${financeCapabilityRoute(capability.skillId)}"`);
    }
    expect(html).not.toContain("<button");
    expect(html).toContain("待开放");
    for (const w of FINANCE_WORKBENCHES) expect(existsSync(resolve(__dirname, `../../app${w.route.split("#")[0]}/page.tsx`))).toBe(true);
    expect(financeCapabilityRoute("unknown")).toBeUndefined();
  });
  it("preserves all 23 baseline apps and their route files", () => {
    expect(Object.keys(APP_RUNTIME)).toHaveLength(23);
    expect(Object.keys(HUB_ROUTE)).toHaveLength(23);
    for (const route of Object.values(HUB_ROUTE)) {
      const path = route.startsWith("/research/") ? "/research/[taskType]" : route.startsWith("/models/") && !["/models/blth-dcf", "/models/cxmt-double-band", "/models/valuation-model-core"].includes(route) ? "/models/[modelId]" : route;
      expect(existsSync(resolve(__dirname, `../../app${path}/page.tsx`)), route).toBe(true);
    }
    for (const path of ["app/page.tsx", "app/skills/page.tsx", "app/valuation-workbench/page.tsx"]) expect(readFileSync(resolve(__dirname, "../..", path), "utf8")).not.toContain("FinanceNavigation");
  });
});

import { readTrialMetadata } from "@/lib/runs/trial-metadata";
it("binds trial metadata to existing owner-scoped history without reclassifying legacy runs", () => {
  const metadata = trial();
  const row = { id: metadata.runId, userId: metadata.memberId, skillId: metadata.skillId, status: "succeeded" as const, runtimeManifest: { financeTrial: metadata } };
  expect(readTrialMetadata(row)).toEqual(metadata);
  expect(readTrialMetadata({ ...row, runtimeManifest: {} })).toBeNull();
  expect(() => readTrialMetadata({ ...row, userId: "other" })).toThrow("TRIAL_HISTORY_BINDING_MISMATCH");
  expect(() => readTrialMetadata({ ...row, status: "failed" })).toThrow("TRIAL_HISTORY_BINDING_MISMATCH");
});
