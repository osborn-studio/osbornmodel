import { describe, expect, it, vi } from "vitest";
import { recordTrialEvent } from "@/lib/runs/trial-events";
import type { RunDetail } from "@/lib/runs/history";
const actorId = "11111111-1111-4111-8111-111111111111";
const runId = "22222222-2222-4222-8222-222222222222";
const run = { id: runId, userId: actorId, status: "succeeded", completedAt: "2026-09-05T00:00:00.000Z", result: { outputs: { ev: 123 } } } as unknown as RunDetail;
describe("trusted run events", () => {
  it("exports the saved artifact and binds server evidence to its owner/run", async () => {
    const store = { getOwn: vi.fn(async () => run), append: vi.fn() };
    const result = await recordTrialEvent(store, actorId, runId, { kind: "export", format: "json" });
    expect(JSON.parse(result.artifact!)).toEqual(run);
    expect(store.getOwn).toHaveBeenCalledWith(actorId, runId);
    expect(store.append).toHaveBeenCalledWith(expect.objectContaining({ actorId, runId, payload: { kind: "export", format: "json" } }));
  });
  it("rejects A/B cross-owner reads before any event or artifact", async () => {
    const store = { getOwn: vi.fn(async () => run), append: vi.fn() };
    await expect(recordTrialEvent(store, runId, runId, { kind: "feedback", rating: "helpful" })).rejects.toMatchObject({ status: 404 });
    expect(store.append).not.toHaveBeenCalled();
  });
  it("allows feedback on failures, rejects exports, client identity and page views", async () => {
    const store = { getOwn: vi.fn(async () => ({ ...run, status: "failed" as const })), append: vi.fn() };
    await recordTrialEvent(store, actorId, runId, { kind: "feedback", rating: "not-helpful" });
    for (const payload of [{ kind: "export", format: "json" }, { kind: "page_view" }, { kind: "feedback", rating: "helpful", actorId }]) {
      await expect(recordTrialEvent(store, actorId, runId, payload)).rejects.toThrow();
    }
    expect(store.append).toHaveBeenCalledTimes(1);
  });
  it("surfaces persistence failure instead of claiming export/feedback success", async () => {
    const store = { getOwn: async () => run, append: async () => { throw new Error("db unavailable"); } };
    await expect(recordTrialEvent(store, actorId, runId, { kind: "export", format: "json" })).rejects.toThrow("db unavailable");
  });
});
