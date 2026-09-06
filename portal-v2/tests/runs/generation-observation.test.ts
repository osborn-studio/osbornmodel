import { expect, it, vi } from "vitest";
import { observeGeneration } from "@/lib/runs/generation-observation";
it.each([200, 400, 502, 503, 504])("observes real response outcome %s without payload logging", async status => {
  const emit = vi.fn();
  const res = await observeGeneration("deck.project-pitch", async () => Response.json({ privateMaterial: "never log me" }, { status }), emit);
  expect(res.status).toBe(status);
  expect(await res.json()).toEqual({ privateMaterial: "never log me" });
  expect(emit.mock.calls[0][0]).toMatchObject({ outcome: status === 200 ? "succeeded" : "failed", httpStatus: status });
  expect(JSON.stringify(emit.mock.calls)).not.toContain("never log me");
  expect(Number(res.headers.get("x-osborn-duration-ms"))).toBeGreaterThanOrEqual(0);
  expect(res.headers.get("x-osborn-run-id")).toBe(emit.mock.calls[0][0].runId);
});
it("records thrown failures without exposing their message", async () => {
  const emit = vi.fn();
  const res = await observeGeneration("equity.generic-dcf", async () => { throw new Error("secret"); }, emit);
  expect(res.status).toBe(502);
  expect(emit.mock.calls[0][0].outcome).toBe("failed");
  expect(await res.text()).not.toContain("secret");
});
