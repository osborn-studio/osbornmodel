import { describe, expect, it } from "vitest";
import { money, pct, moic } from "@/lib/models/dc-platform/format";

describe("dc-platform formatters (golden — must match pre-refactor DcPlatformStudio.tsx 输出)", () => {
  it("money", () => {
    expect(money(1234.5)).toBe("1,234.5");
    expect(money(null)).toBe("—");
    expect(money(undefined)).toBe("—");
    expect(money(Infinity)).toBe("—");
    expect(money(3.14159, 3)).toBe("3.142");
  });
  it("pct", () => {
    expect(pct(0.1234)).toBe("12.3%");
    expect(pct(null)).toBe("—");
    expect(pct(0.1, 2)).toBe("10.00%");
    expect(pct(NaN)).toBe("—");
  });
  it("moic", () => {
    expect(moic(2.1345)).toBe("2.13×");
    expect(moic(null)).toBe("—");
    expect(moic(1.5, 1)).toBe("1.5×");
    expect(moic(-Infinity)).toBe("—");
  });
});
