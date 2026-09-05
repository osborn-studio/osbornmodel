import { beforeEach, afterEach, expect, it, vi } from "vitest";
vi.mock("@/lib/auth-server", async original => ({ ...await original<typeof import("@/lib/auth-server")>(), requireUser: vi.fn() }));
const store = { getOwn: vi.fn(), append: vi.fn() };
vi.mock("@/lib/runs/server", () => ({ consumeRunRateLimit: vi.fn(async () => true), serverTrialEventStore: vi.fn(async () => store) }));
import { AccessError, requireUser } from "@/lib/auth-server";
import { POST } from "@/app/api/runs/[runId]/events/route";
const owner = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";
function request(body: unknown = { kind: "export", format: "json" }) {
  return POST(new Request(`http://test/api/runs/${id}/events`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ runId: id }) });
}
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("RUN_HISTORY_ENABLED", "true"); vi.stubEnv("FINANCE_TRIAL_EVENTS_ENABLED", "true");
  vi.mocked(requireUser).mockResolvedValue({ id: owner, tier: "free", role: null, status: "active" });
  store.getOwn.mockResolvedValue({ id, userId: owner, status: "succeeded", completedAt: "2026-09-05T00:00:00.000Z", result: { value: 123 } });
  store.append.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());
it("rejects anonymous requests before reading history", async () => {
  vi.mocked(requireUser).mockRejectedValue(new AccessError(401, "login required"));
  expect((await request()).status).toBe(401); expect(store.getOwn).not.toHaveBeenCalled();
});
it("does not give an ordinary B user A's artifact or feedback access", async () => {
  vi.mocked(requireUser).mockResolvedValue({ id, tier: "free", role: null, status: "active" });
  expect((await request()).status).toBe(404); expect(store.append).not.toHaveBeenCalled();
});
it("returns an owned saved JSON attachment only after appending the event", async () => {
  const response = await request(); expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("content-disposition")).toContain(id);
  expect((await response.json()).result).toEqual({ value: 123 });
  expect(store.append).toHaveBeenCalledOnce();
});
it("surfaces event storage failures", async () => {
  store.append.mockRejectedValue(new Error("sensitive database detail"));
  const response = await request({ kind: "feedback", rating: "helpful" });
  expect(response.status).toBe(503); expect(await response.text()).not.toContain("sensitive");
});
it("keeps the additive event feature closed until enabled", async () => {
  vi.stubEnv("FINANCE_TRIAL_EVENTS_ENABLED", "false");
  expect((await request()).status).toBe(503); expect(store.getOwn).not.toHaveBeenCalled();
});
it("rejects unsupported exports and client-authored identity", async () => {
  expect((await request({ kind: "export", format: "xlsx" })).status).toBe(400);
  expect((await request({ kind: "feedback", rating: "helpful", actorId: id })).status).toBe(400);
});
