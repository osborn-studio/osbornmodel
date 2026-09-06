import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { sampleInput, MODEL_ID } from "@/lib/finance-kernels/three-statement";
import { financeRuntimeState, threeStatementEnabled } from "@/lib/playground/finance-flags";
import { FinanceNavigation } from "@/components/FinanceNavigation";
import ThreeStatement from "@/components/finance/ThreeStatement";
import { financeCapabilityRoute } from "@/lib/playground/finance-registry";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), rate: vi.fn(), history: vi.fn(), store: vi.fn(), eventStore: vi.fn() }));
vi.mock("@/lib/auth-server", () => ({ assertEntitled: mocks.auth, accessErrorResponse: (e: { status?: number }) => [401, 403].includes(e.status!) ? Response.json({ error: "Access denied" }, { status: e.status }) : null }));
vi.mock("@/lib/runs/server", () => ({ consumeRunRateLimit: mocks.rate, serverOwnerRunHistory: mocks.history, serverRunStore: mocks.store, serverTrialEventStore: mocks.eventStore }));
import { memoryStore } from "./store-fixture";
import { GET, POST } from "@/app/api/finance/three-statement/route";
const A = "11111111-1111-4111-8111-111111111111";
const flags = { FINANCE_THREE_STATEMENT_ENABLED: "true", RUN_PERSISTENCE_ENABLED: "true", RUN_HISTORY_ENABLED: "true", RUN_REPLAY_ENABLED: "true", FINANCE_TRIAL_EVENTS_ENABLED: "true" };
function request(body: unknown) { return new Request("https://portal.test/api/finance/three-statement", { method: "POST", body: JSON.stringify(body) }); }
beforeEach(() => { vi.resetAllMocks(); for (const [k, v] of Object.entries(flags)) vi.stubEnv(k, v); mocks.auth.mockResolvedValue({ id: A }); mocks.rate.mockResolvedValue(true); mocks.history.mockResolvedValue({ getOwn: vi.fn().mockResolvedValue(null), listOwn: vi.fn().mockResolvedValue([]) }); });
describe("F3 request boundary", () => {
  it.each([401, 403])("rejects %s before data or computation", async status => {
    mocks.auth.mockRejectedValue({ status }); expect((await POST(request({ action: "sample", idempotencyKey: "sample-key" }))).status).toBe(status); expect(mocks.store).not.toHaveBeenCalled(); expect(mocks.history).not.toHaveBeenCalled();
  });
  it("flags fail closed for sample, history, replay and export", async () => {
    for (const k of Object.keys(flags)) { vi.stubEnv(k, "false"); expect(threeStatementEnabled()).toBe(false); expect((await GET(new Request("https://portal.test/api/finance/three-statement?sample=true"))).status).toBe(503); for (const action of ["sample", "replay", "export"]) expect((await POST(request({ action }))).status).toBe(503); vi.stubEnv(k, "true"); }
    expect(threeStatementEnabled({})).toBe(false); expect(threeStatementEnabled({ ...flags, FINANCE_THREE_STATEMENT_ENABLED: "TRUE" })).toBe(false);
  });
  it("rate limits fail closed, body bytes are bounded without trusting Content-Length", async () => {
    mocks.rate.mockResolvedValue(false); expect((await POST(request({ action: "sample" }))).status).toBe(429);
    mocks.rate.mockRejectedValue(Error("unavailable")); expect((await POST(request({}))).status).toBe(503);
    mocks.rate.mockResolvedValue(true); expect((await POST(new Request("https://portal.test/api", { method: "POST", body: "x".repeat(131073) }))).status).toBe(413);
    expect((await POST(new Request("https://portal.test/api", { method: "POST", body: "{" }))).status).toBe(400);
  });
  it("strict schema rejects spoofed ownership, live, excess metrics and unsupported formats", async () => {
    for (const body of [{ action: "sample", idempotencyKey: "sample-key", userId: A }, { action: "run", mode: "live", input: sampleInput, idempotencyKey: "sample-key" }, { action: "run", mode: "upload", input: { ...sampleInput, forecasts: Array(11).fill(sampleInput.forecasts[0]) }, idempotencyKey: "sample-key" }, { action: "export", runId: A, format: "xlsx" }]) expect((await POST(request(body))).status).toBe(422);
    expect(mocks.store).not.toHaveBeenCalled();
  });
  it("owner-scoped read/replay/export returns 404 for another owner's UUID", async () => {
    expect((await GET(new Request(`https://portal.test/api?runId=${A}`))).status).toBe(404);
    for (const body of [{ action: "replay", runId: A, idempotencyKey: "replay-key" }, { action: "export", runId: A, format: "html" }]) expect((await POST(request(body))).status).toBe(404);
    expect(mocks.store).not.toHaveBeenCalled(); expect(mocks.eventStore).not.toHaveBeenCalled();
  });
  it("HTTP sample → refresh → replay → JSON/HTML export, then owner B cannot read or export", async () => {
    const memory = memoryStore(); mocks.store.mockReturnValue(memory.store);
    const append = vi.fn();
    const getOwn = async (user: string, id: string) => { const r = memory.details.get(id); return r?.userId === user ? r : null; };
    mocks.history.mockResolvedValue({ getOwn, listOwn: async () => [...memory.details.values()] });
    mocks.eventStore.mockResolvedValue({ getOwn, append });
    const submitted = await POST(request({ action: "sample", idempotencyKey: "http-sample-key" }));
    expect(submitted.status).toBe(201); const saved = await submitted.json();
    expect(saved.trial.memberId).toBe(A); expect(saved.trial.runId).toBe(saved.runId);
    const detail = await GET(new Request(`https://portal.test/api?runId=${saved.runId}`)); expect(await detail.json()).toEqual(saved);
    const uploaded = await POST(request({ action: "run", mode: "upload", input: { ...sampleInput, scenario: "bear" }, idempotencyKey: "http-upload-key" }));
    expect(uploaded.status).toBe(201); const uploadSaved = await uploaded.json();
    expect(uploadSaved.trial).toMatchObject({ mode: "upload", data: { mode: "user-provided" } });
    expect(uploadSaved.output.forecast.scenario).toBe("bear");
    const replay = await POST(request({ action: "replay", runId: saved.runId, idempotencyKey: "http-replay-key" }));
    expect(replay.status).toBe(201); expect((await replay.json()).replayResult).toBe("identical");
    for (const format of ["json", "html"]) { const exported = await POST(request({ action: "export", runId: saved.runId, format })); expect(exported.status).toBe(200); expect(await exported.text()).toContain(format === "html" ? "Demo Industrial Systems" : saved.runId); }
    expect(append).toHaveBeenCalledTimes(2);
    mocks.auth.mockResolvedValue({ id: "22222222-2222-4222-8222-222222222222" });
    expect(await (await GET(new Request("https://portal.test/api"))).json()).toEqual({ runs: [] });
    expect((await GET(new Request(`https://portal.test/api?runId=${saved.runId}`))).status).toBe(404);
    expect((await POST(request({ action: "export", runId: saved.runId, format: "json" }))).status).toBe(404);
    expect(append).toHaveBeenCalledTimes(2);
  });
  it("sample and list only use permission-checked fixed resources", async () => {
    const res = await GET(new Request("https://portal.test/api?sample=true")); expect(res.status).toBe(200); expect((await res.json()).input).toEqual(sampleInput);
    expect(mocks.auth).toHaveBeenCalledWith("skill", "finance.three-statement-forecast");
    const list = vi.fn().mockResolvedValue([]); mocks.history.mockResolvedValue({ listOwn: list });
    expect((await GET(new Request("https://portal.test/api"))).status).toBe(200); expect(list).toHaveBeenCalledWith(expect.objectContaining({ modelId: MODEL_ID, limit: 25 }));
  });
});
describe("F3 navigation and card parity", () => {
  it("same feature gate drives finance catalog and workbench route while live remains false", () => {
    expect(financeCapabilityRoute("finance.three-statement-forecast")).toBe("/finance/lab?skill=finance.three-statement-forecast");
    expect(financeRuntimeState("finance.three-statement-forecast")).toEqual({ state: "available", modes: ["sample", "upload"], live: false });
    expect(financeRuntimeState("equity.transaction-comps").state).toBe("planned");
    expect(renderToStaticMarkup(<FinanceNavigation only="statements" />)).toContain("样例 / 上传已开放");
    vi.stubEnv("FINANCE_THREE_STATEMENT_ENABLED", "false"); expect(renderToStaticMarkup(<FinanceNavigation only="statements" />)).toContain("待开放 · F3");
    const html = renderToStaticMarkup(<ThreeStatement />); for (const label of ["finance.three-statement-forecast", "一键运行合成样例", "保存预测运行", "刷新历史", "导出 JSON", "导出 HTML", "编辑内容未保存"]) expect(html).toContain(label);
  });
});

it("failed saves remain failures, idempotency conflicts do not overwrite baseline, and feedback appends", async () => {
  const memory = memoryStore(); mocks.store.mockReturnValue(memory.store);
  const getOwn = async (user: string, id: string) => { const r = memory.details.get(id); return r?.userId === user ? r : null; };
  mocks.history.mockResolvedValue({ getOwn, listOwn: async () => [...memory.details.values()] });
  const append = vi.fn(); mocks.eventStore.mockResolvedValue({ getOwn, append });
  const first = await (await POST(request({ action: "sample", idempotencyKey: "fixed-request" }))).json();
  const before = JSON.stringify(memory.details.get(first.runId));
  expect((await POST(request({ action: "run", mode: "upload", input: sampleInput, idempotencyKey: "fixed-request" }))).status).toBe(409);
  const feedback = await POST(request({ action: "feedback", runId: first.runId, rating: "helpful" }));
  expect(feedback.status).toBe(200); expect(append).toHaveBeenCalledOnce();
  expect(JSON.stringify(memory.details.get(first.runId))).toBe(before);
  memory.store.record = vi.fn().mockRejectedValue(Error("save failed"));
  const failed = await POST(request({ action: "sample", idempotencyKey: "failure-new" }));
  expect(failed.status).toBe(503); expect(await failed.text()).not.toContain("<html");
});
it("HTTP rejects artifact corruption for history, replay, export and feedback before evidence",async()=>{
 const memory=memoryStore();mocks.store.mockReturnValue(memory.store);
 const getOwn=async(user:string,id:string)=>{const r=memory.details.get(id);return r?.userId===user?r:null;};
 mocks.history.mockResolvedValue({getOwn,listOwn:async()=>[...memory.details.values()]});const append=vi.fn();mocks.eventStore.mockResolvedValue({getOwn,append});
 const saved=await(await POST(request({action:"sample",idempotencyKey:"artifact-http"}))).json();
 memory.details.get(saved.runId)!.hashes.output="sha256:"+"f".repeat(64);
 expect((await GET(new Request(`https://portal.test/api?runId=${saved.runId}`))).status).toBe(409);
 for(const body of [{action:"replay",runId:saved.runId,idempotencyKey:"artifact-replay"},{action:"export",runId:saved.runId,format:"json"},{action:"export",runId:saved.runId,format:"html"},{action:"feedback",runId:saved.runId,rating:"helpful"}]) expect((await POST(request(body))).status).toBe(409);
 expect(append).not.toHaveBeenCalled();expect(memory.records).toHaveLength(1);
});
it("event persistence failure prevents delivery of HTML/JSON exports",async()=>{
 const memory=memoryStore();mocks.store.mockReturnValue(memory.store);
 const getOwn=async(user:string,id:string)=>{const r=memory.details.get(id);return r?.userId===user?r:null;};
 mocks.history.mockResolvedValue({getOwn,listOwn:async()=>[]});mocks.eventStore.mockResolvedValue({getOwn,append:async()=>{throw Error("event save failed");}});
 const saved=await(await POST(request({action:"sample",idempotencyKey:"event-http"}))).json();
 for(const format of ["html","json"]){const response=await POST(request({action:"export",runId:saved.runId,format}));expect(response.status).toBe(503);expect(response.headers.has("content-disposition")).toBe(false);expect(await response.text()).not.toContain("income_statement");}
});
it("enforces the exact byte boundary, declared length and malformed UTF-8",async()=>{
 const memory=memoryStore();mocks.store.mockReturnValue(memory.store);
 mocks.history.mockResolvedValue({getOwn:async(user:string,id:string)=>{const r=memory.details.get(id);return r?.userId===user?r:null;},listOwn:async()=>[]});
 const body=JSON.stringify({action:"sample",idempotencyKey:"byte-boundary"});
 for(const size of [32768,32769]){const res=await POST(new Request("https://portal.test/api",{method:"POST",body:body+" ".repeat(size-body.length)}));expect(res.status).toBe(size===32769?413:201);}
 expect((await POST(new Request("https://portal.test/api",{method:"POST",body,headers:{"content-length":"32769"}}))).status).toBe(413);
 expect((await POST(new Request("https://portal.test/api",{method:"POST",body:new Uint8Array([0xff])}))).status).toBe(400);
 expect((await POST(new Request("https://portal.test/api",{method:"POST",body:"中".repeat(11000)}))).status).toBe(413);
 const altered=structuredClone(sampleInput);altered.forecasts[0].revenue_growth=.2;
 expect((await POST(request({action:"run",mode:"sample",input:altered,idempotencyKey:"sample-altered"}))).status).toBe(422);
});
