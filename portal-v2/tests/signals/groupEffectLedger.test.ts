import { describe, it, expect } from "vitest";
import { computeLedger, classifyLevel, DEFAULT_CONFIG, L_STRONG, L_WEAK } from "@/lib/signals/groupEffectLedger";
import sample from "@/lib/signals/sample-records.json";

describe("group-effect-ledger compute (golden)", () => {
  const led = computeLedger(sample as never);
  it("reproduces the reference strength distribution", () => {
    expect(led.dashboard.strengthDist).toEqual({ strong: 22, mid: 9, weak: 23 });
  });
  it("matches reentered=3 and blindSpots=14", () => {
    expect(led.dashboard.reenteredCount).toBe(3);
    expect(led.blindSpots.length).toBe(14);
  });
  it("uniqueTargets=54, asOf=20260629", () => {
    expect(led.dashboard.uniqueTargets).toBe(54);
    expect(led.asOf).toBe("20260629");
  });
  it("staleness cap: over-signaled high-UP/DC name is 弱信号", () => {
    const t = { code: "X", up: 9, dc: 9, signalCount: 50, firstDate: "20260101", lastDate: "20260101" };
    expect(classifyLevel({ ...t } as never, DEFAULT_CONFIG, "20260101")).toBe(L_WEAK);
  });
  it("is deterministic + config-driven (raising strongUP cannot grow 强信号)", () => {
    const base = led.dashboard.strengthDist.strong;
    const harder = computeLedger(sample as never, { strongUP: 6.5, strongDC: 4.5 });
    expect(harder.dashboard.strengthDist.strong).toBeLessThanOrEqual(base);
    expect(L_STRONG).toBe("💪 强信号");
  });
});
