import { describe, expect, it } from "vitest";
import { pct, fmtDate, num, levelColor } from "@/lib/models/signals/format";
import { L_STRONG, L_MID, L_WEAK } from "@/lib/signals/groupEffectLedger";

describe("group-effect-ledger formatters (golden — must match pre-refactor components/GroupEffectLedger.tsx 输出)", () => {
  it("pct", () => {
    expect(pct(0.1234)).toBe("12.3%");
    expect(pct(null)).toBe("—");
    expect(pct(undefined)).toBe("—");
    expect(pct(NaN)).toBe("—");
    expect(pct(0.1, 2)).toBe("10.00%");
  });

  it("fmtDate", () => {
    expect(fmtDate("20260629")).toBe("2026-06-29");
    expect(fmtDate(undefined)).toBe("—");
    expect(fmtDate("")).toBe("—");
    expect(fmtDate("2026")).toBe("2026");
    expect(fmtDate("2026-06-29")).toBe("2026-06-29");
  });

  it("num", () => {
    expect(num(1234.5)).toBe("1,234.50");
    expect(num(null)).toBe("—");
    expect(num(undefined)).toBe("—");
    expect(num(Infinity)).toBe("—");
    expect(num(3.14159, 3)).toBe("3.142");
  });

  it("levelColor", () => {
    expect(levelColor(L_STRONG)).toEqual({ fg: "#1f7a4d", bg: "rgba(31,122,77,.1)" });
    expect(levelColor(L_MID)).toEqual({ fg: "#9a6a12", bg: "rgba(196,154,58,.14)" });
    expect(levelColor(L_WEAK)).toEqual({ fg: "#5f6c82", bg: "var(--border-soft)" });
  });
});
