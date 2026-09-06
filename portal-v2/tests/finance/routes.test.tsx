import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { sampleInput, MODEL_ID } from "@/lib/finance-kernels/trading-comps";
import { financeRuntimeState, tradingCompsEnabled } from "@/lib/playground/finance-flags";
import { FinanceNavigation } from "@/components/FinanceNavigation";
import TradingComps from "@/components/valuation-workbench/TradingComps";
import { financeCapabilityRoute } from "@/lib/playground/finance-registry";
import { inputCSV } from "@/lib/finance-kernels/trading-comps/csv";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), rate: vi.fn(), history: vi.fn(), store: vi.fn(), eventStore: vi.fn() }));
vi.mock("@/lib/auth-server", () => ({ assertEntitled: mocks.auth, accessErrorResponse: (e: { status?: number }) => [401, 403].includes(e.status!) ? Response.json({ error: "Access denied" }, { status: e.status }) : null }));
vi.mock("@/lib/runs/server", () => ({ consumeRunRateLimit: mocks.rate, serverOwnerRunHistory: mocks.history, serverRunStore: mocks.store, serverTrialEventStore: mocks.eventStore }));
import { memoryStore } from "./store-fixture";
import { GET, POST } from "@/app/api/finance/trading-comps/route";
const A = "11111111-1111-4111-8111-111111111111";
const flags = { FINANCE_TRADING_COMPS_ENABLED: "true", RUN_PERSISTENCE_ENABLED: "true", RUN_HISTORY_ENABLED: "true", RUN_REPLAY_ENABLED: "true", FINANCE_TRIAL_EVENTS_ENABLED: "true" };
function request(body: unknown) { return new Request("https://portal.test/api/finance/trading-comps", { method: "POST", body: JSON.stringify(body) }); }
beforeEach(() => { vi.resetAllMocks(); for (const [k, v] of Object.entries(flags)) vi.stubEnv(k, v); mocks.auth.mockResolvedValue({ id: A }); mocks.rate.mockResolvedValue(true); mocks.history.mockResolvedValue({ getOwn: vi.fn().mockResolvedValue(null), listOwn: vi.fn().mockResolvedValue([]) }); });
describe("F1 request boundary", () => {
  it.each([401, 403])("rejects %s before data or computation", async status => {
    mocks.auth.mockRejectedValue({ status }); expect((await POST(request({ action: "sample", idempotencyKey: "sample-key" }))).status).toBe(status); expect(mocks.store).not.toHaveBeenCalled(); expect(mocks.history).not.toHaveBeenCalled();
  });
  it("flags fail closed for sample, history, replay and export", async () => {
    for (const k of Object.keys(flags)) { vi.stubEnv(k, "false"); expect(tradingCompsEnabled()).toBe(false); expect((await GET(new Request("https://portal.test/api/finance/trading-comps?sample=true"))).status).toBe(503); for (const action of ["sample", "replay", "export"]) expect((await POST(request({ action }))).status).toBe(503); vi.stubEnv(k, "true"); }
    expect(tradingCompsEnabled({})).toBe(false); expect(tradingCompsEnabled({ ...flags, FINANCE_TRADING_COMPS_ENABLED: "TRUE" })).toBe(false);
  });
  it("rate limits fail closed, body bytes are bounded without trusting Content-Length", async () => {
    mocks.rate.mockResolvedValue(false); expect((await POST(request({ action: "sample" }))).status).toBe(429);
    mocks.rate.mockRejectedValue(Error("unavailable")); expect((await POST(request({}))).status).toBe(503);
    mocks.rate.mockResolvedValue(true); expect((await POST(new Request("https://portal.test/api", { method: "POST", body: "x".repeat(131073) }))).status).toBe(413);
    expect((await POST(new Request("https://portal.test/api", { method: "POST", body: "{" }))).status).toBe(400);
  });
  it("strict schema rejects spoofed ownership, live, excess peers and unsupported formats", async () => {
    for (const body of [{ action: "sample", idempotencyKey: "sample-key", userId: A }, { action: "run", mode: "live", input: sampleInput, idempotencyKey: "sample-key" }, { action: "run", mode: "upload", input: { ...sampleInput, peers: Array(101).fill(sampleInput.peers[0]) }, idempotencyKey: "sample-key" }, { action: "export", runId: A, format: "xlsx" }]) expect((await POST(request(body))).status).toBe(422);
    expect(mocks.store).not.toHaveBeenCalled();
  });
  it("owner-scoped read/replay/export returns 404 for another owner's UUID", async () => {
    expect((await GET(new Request(`https://portal.test/api?runId=${A}`))).status).toBe(404);
    for (const body of [{ action: "replay", runId: A, idempotencyKey: "replay-key" }, { action: "export", runId: A, format: "csv" }]) expect((await POST(request(body))).status).toBe(404);
    expect(mocks.store).not.toHaveBeenCalled(); expect(mocks.eventStore).not.toHaveBeenCalled();
  });
  it("standard CSV is validated server-side before persistence", async () => {
    const { peers: _peers, ...methodology } = sampleInput; void _peers;
    expect((await POST(request({ action: "csv", csv: "bad", methodology, idempotencyKey: "upload-key" }))).status).toBe(422);
    mocks.store.mockReturnValue({ findByIdempotency: async () => null, probeActiveVersion: async () => "wrong" });
    expect((await POST(request({ action: "csv", csv: inputCSV(sampleInput), methodology, idempotencyKey: "upload-key" }))).status).toBe(503);
    expect(mocks.store).toHaveBeenCalledOnce();
  });
  it("HTTP sample → refresh → replay → JSON/CSV export, then owner B cannot read or export", async () => {
    const memory = memoryStore(); mocks.store.mockReturnValue(memory.store);
    const append = vi.fn();
    const getOwn = async (user: string, id: string) => { const r = memory.details.get(id); return r?.userId === user ? r : null; };
    mocks.history.mockResolvedValue({ getOwn, listOwn: async () => [...memory.details.values()] });
    mocks.eventStore.mockResolvedValue({ getOwn, append });
    const submitted = await POST(request({ action: "sample", idempotencyKey: "http-sample-key" }));
    expect(submitted.status).toBe(201); const saved = await submitted.json();
    expect(saved.trial.memberId).toBe(A); expect(saved.trial.runId).toBe(saved.runId);
    const detail = await GET(new Request(`https://portal.test/api?runId=${saved.runId}`)); expect(await detail.json()).toEqual(saved);
    const { peers: uploadPeers, ...methodology } = sampleInput;
    const uploaded = await POST(request({ action: "csv", csv: inputCSV({ ...sampleInput, peers: uploadPeers.slice(0, 2) }), methodology, idempotencyKey: "http-upload-key" }));
    expect(uploaded.status).toBe(201);
    const uploadSaved = await uploaded.json();
    expect(uploadSaved.trial).toMatchObject({ mode: "upload", data: { mode: "user-provided" } });
    expect(uploadSaved.output.peers).toHaveLength(2);
    const replay = await POST(request({ action: "replay", runId: saved.runId, idempotencyKey: "http-replay-key" }));
    expect(replay.status).toBe(201); expect((await replay.json()).replayResult).toBe("identical");
    for (const format of ["json", "csv"]) { const exported = await POST(request({ action: "export", runId: saved.runId, format })); expect(exported.status).toBe(200); expect(await exported.text()).toContain(saved.runId); }
    expect(append).toHaveBeenCalledTimes(2);
    mocks.auth.mockResolvedValue({ id: "22222222-2222-4222-8222-222222222222" });
    expect(await (await GET(new Request("https://portal.test/api"))).json()).toEqual({ runs: [] });
    expect((await GET(new Request(`https://portal.test/api?runId=${saved.runId}`))).status).toBe(404);
    expect((await POST(request({ action: "export", runId: saved.runId, format: "json" }))).status).toBe(404);
    expect(append).toHaveBeenCalledTimes(2);
  });
  it("sample and list only use permission-checked fixed resources", async () => {
    const res = await GET(new Request("https://portal.test/api?sample=true")); expect(res.status).toBe(200); expect((await res.json()).input).toEqual(sampleInput);
    expect(mocks.auth).toHaveBeenCalledWith("skill", "equity.trading-comps");
    const list = vi.fn().mockResolvedValue([]); mocks.history.mockResolvedValue({ listOwn: list });
    expect((await GET(new Request("https://portal.test/api"))).status).toBe(200); expect(list).toHaveBeenCalledWith(expect.objectContaining({ modelId: MODEL_ID, limit: 25 }));
  });
});
describe("F1 navigation and card parity", () => {
  it("same feature gate drives finance catalog and workbench route while live remains false", () => {
    expect(financeCapabilityRoute("equity.trading-comps")).toBe("/finance/lab?skill=equity.trading-comps");
    expect(financeRuntimeState("equity.trading-comps")).toEqual({ state: "available", modes: ["sample", "upload"], live: false });
    expect(financeRuntimeState("equity.transaction-comps").state).toBe("planned");
    expect(renderToStaticMarkup(<FinanceNavigation only="valuation" />)).toContain("样例 / 上传已开放");
    vi.stubEnv("FINANCE_TRADING_COMPS_ENABLED", "false"); expect(renderToStaticMarkup(<FinanceNavigation only="valuation" />)).toContain("待开放 · F1");
    const html = renderToStaticMarkup(<TradingComps />); for (const label of ["一键运行合成样例", "上传 CSV", "EV 桥与倍数", "刷新历史", "导出 JSON", "导出 CSV", "未保存预览"]) expect(html).toContain(label);
  });
});
