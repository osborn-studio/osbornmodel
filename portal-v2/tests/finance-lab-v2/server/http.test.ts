import { beforeEach, expect, it, vi } from "vitest";
import { createCalculationHandlers } from "../../../lib/finance-lab-v2/server/http";
import type { CalculationDependencies } from "../../../lib/finance-lab-v2/server/http";
import { AccessError } from "../../../lib/auth-server";
import type { RunDetail } from "../../../lib/runs/history";
import type { StoredRun } from "../../../lib/runs/service";
import { KERNEL_DIGEST } from "../../../lib/finance-lab-v2/server/contract";
const owner = "11111111-1111-4111-8111-111111111111";
const url = "https://portal.example/api/finance/lab/calculations?skillId=equity.dcf-workbook";
let dependencies: CalculationDependencies;
beforeEach(() => {
  dependencies = {
    authorize: vi.fn(async () => ({ id: owner })), enabled: () => true,
    consumeRate: vi.fn(async () => true),
    history: async () => ({ getOwn: vi.fn(async () => null), listOwn: vi.fn(async () => []) }),
    store: vi.fn(() => { throw new Error("Unexpected write"); }),
    events: async () => ({ append: vi.fn() }),
  };
});
it("sample retrieval checks the exact canonical skill and returns only supplied synthetic data", async () => {
  const response = await createCalculationHandlers(dependencies).GET(new Request(url + "&sample=true"));
  expect(response.status).toBe(200); expect(dependencies.authorize).toHaveBeenCalledWith("equity.dcf-workbook");
  expect((await response.json()).input.inputMode).toBe("synthetic");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});
it("denied skill and disabled cloud flag cannot expose samples", async () => {
  dependencies.authorize = vi.fn(async () => { throw new AccessError(403, "Denied"); });
  expect((await createCalculationHandlers(dependencies).GET(new Request(url + "&sample=true"))).status).toBe(403);
  dependencies.authorize = async () => ({ id: owner }); dependencies.enabled = () => false;
  expect((await createCalculationHandlers(dependencies).GET(new Request(url + "&sample=true"))).status).toBe(503);
});
it("unknown skill, repeated query keys and excessive page sizes are rejected", async () => {
  for (const target of [url + "&skillId=equity.stock-monitoring", url + "&limit=10000", url + "&extra=true", url.replace("equity.dcf-workbook", "unknown")]) {
    expect((await createCalculationHandlers(dependencies).GET(new Request(target))).status).toBe(422);
  }
});
it("malformed input still consumes submit rate limit and never touches the store", async () => {
  const response = await createCalculationHandlers(dependencies).POST(new Request(url, { method: "POST", body: "not json" }));
  expect(response.status).toBe(400); expect(dependencies.consumeRate).toHaveBeenCalledWith(owner, "submit"); expect(dependencies.store).not.toHaveBeenCalled();
});
it("stream byte limit is enforced without content-length", async () => {
  const response = await createCalculationHandlers(dependencies).POST(new Request(url, { method: "POST", body: " ".repeat(1024 * 1024 + 1) }));
  expect(response.status).toBe(413);
});
it("rate limiter fails closed and credential-bearing failures are not exposed", async () => {
  dependencies.consumeRate = async () => false;
  expect((await createCalculationHandlers(dependencies).GET(new Request(url))).status).toBe(429);
  dependencies.consumeRate = async () => { throw new Error("postgres password=should-never-leak"); };
  const response = await createCalculationHandlers(dependencies).GET(new Request(url));
  expect(response.status).toBe(503); expect(await response.text()).not.toContain("password");
});
it("cross-origin mutation is rejected before store access", async () => {
  const response = await createCalculationHandlers(dependencies).POST(new Request(url, { method: "POST", headers: { origin: "https://attacker.example" }, body: JSON.stringify({ action: "sample", idempotencyKey: "sample-key-01" }) }));
  expect(response.status).toBe(403); expect(dependencies.store).not.toHaveBeenCalled();
});
it("owner missing run returns 404 for read, replay, feedback and export", async () => {
  const runId = "33333333-3333-4333-8333-333333333333";
  const handlers = createCalculationHandlers(dependencies);
  expect((await handlers.GET(new Request(url + `&runId=${runId}`))).status).toBe(404);
  for (const body of [{ action: "replay", runId, idempotencyKey: "replay-key-01" }, { action: "feedback", runId, rating: "helpful" }, { action: "export", runId, format: "html" }]) {
    expect((await handlers.POST(new Request(url, { method: "POST", body: JSON.stringify(body) }))).status).toBe(404);
  }
  expect(dependencies.store).not.toHaveBeenCalled();
});
it("HTTP saves, reopens, paginates, replays, exports and appends feedback against the same retained owner run", async () => {
  const rows = new Map<string, RunDetail>(); const append = vi.fn(async () => {});
  dependencies.events = async () => ({ append });
  dependencies.history = async () => ({ getOwn: async (user, id) => rows.get(id)?.userId === user ? rows.get(id)! : null, listOwn: async () => [...rows.values()].reverse() });
  dependencies.store = () => ({
    findByIdempotency: async () => null, probeActiveVersion: async () => "2.0.0",
    async record(record) {
      const id = crypto.randomUUID();
      const row: RunDetail = {
        id, userId: record.userId, modelId: record.modelId, modelName: record.modelId, modelVersion: "2.0.0", versionStatus: "active", engineArtifactDigest: KERNEL_DIGEST,
        status: record.status, createdAt: "2026-09-06T00:00:00Z", completedAt: "2026-09-06T00:00:00Z", submittedInput: record.submittedInput, effectiveInput: record.effectiveInput, defaultsApplied: record.defaultsApplied, effectiveConfig: record.effectiveConfig,
        inputSchemaVersion: record.inputSchemaVersion, outputSchemaVersion: record.outputSchemaVersion, result: record.result, resultDisplaySummary: record.resultDisplaySummary,
        hashes: { input: record.inputHash, output: record.outputHash, request: record.requestHash, config: record.configHash, provenance: record.provenanceHash, snapshots: record.snapshotSetHash, executionManifest: record.executionManifestHash },
        provenanceStatus: record.provenanceStatus, missingProvenance: [], runtimeManifest: record.runtimeManifest, replayOfRunId: record.replayOfRunId, replayResult: record.replayResult, replayDiff: [], replayUnavailableReason: null,
        errorCode: null, errorStage: null, safeErrorMessage: null, skillId: record.skillId ?? null, runtimeKind: "model", parentRunId: null, context: record.context ?? null, versionTuple: record.versionTuple ?? null, checks: record.checks ?? [], warnings: record.warnings ?? [], sourceReferences: record.sourceReferences ?? [], workflowRevision: null,
      };
      rows.set(id, row); return { ...row, requestHash: record.requestHash } as StoredRun;
    },
  });
  const handlers = createCalculationHandlers(dependencies);
  const post = (body: unknown) => handlers.POST(new Request(url, { method: "POST", body: JSON.stringify(body) }));
  const created = await post({ action: "sample", idempotencyKey: "sample-http-001" }); expect(created.status).toBe(201);
  const saved = await created.json(); expect(saved.meta.mode).toBe("sample"); expect(saved.output.summary.perShare).toBeCloseTo(90, 9);
  const loaded = await handlers.GET(new Request(url + `&runId=${saved.runId}`)); expect(await loaded.json()).toEqual(saved);
  const replay = await post({ action: "replay", runId: saved.runId, idempotencyKey: "replay-http-001" }); expect(replay.status).toBe(201);
  expect((await replay.json()).replayResult).toBe("identical");
  const list = await handlers.GET(new Request(url + "&limit=1")); const page = await list.json(); expect(page.runs).toHaveLength(1); expect(page.nextCursor).toEqual(expect.any(String));
  const feedback = await post({ action: "feedback", runId: saved.runId, rating: "helpful", comment: "Checked against a hand calculation" }); expect(feedback.status).toBe(200);
  expect(append).toHaveBeenCalledWith(expect.objectContaining({ runId: saved.runId, actorId: owner, payload: { kind: "feedback", rating: "helpful", comment: "Checked against a hand calculation" } }));
  for (const format of ["json", "html"]) {
    const artifact = await post({ action: "export", runId: saved.runId, format });
    expect(artifact.status).toBe(200); expect(artifact.headers.get("content-disposition")).toContain(saved.runId);
    expect(artifact.headers.get("content-security-policy")).toContain("sandbox"); expect(await artifact.text()).toContain(saved.runId);
  }
  expect(append).toHaveBeenCalledTimes(3); expect(rows).toHaveLength(2);
});
