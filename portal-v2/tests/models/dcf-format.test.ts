import { describe, expect, it } from "vitest";
import { num, pct, axis, heatColor } from "@/lib/models/dcf/format";

describe("dcf formatters (golden — must match pre-refactor output)", () => {
  it("num", () => { expect(num(1234.5)).toBe("1,234.50"); expect(num(null)).toBe("—"); expect(num(3.14159, 3)).toBe("3.142"); expect(num(Infinity)).toBe("—"); });
  it("pct", () => { expect(pct(0.1234)).toBe("12.34%"); expect(pct(null)).toBe("—"); expect(pct(0.1, 1)).toBe("10.0%"); });
  it("axis", () => { expect(axis("x")).toBe("x"); expect(axis(0.5)).toBe("50.0%"); expect(axis(12)).toBe("12.00"); expect(axis(NaN)).toBe("—"); });
  // 固定当前 DcfStudio 的行为（逐字提取）；t=0.5 处 rgb(220,235,46) 为既有渲染值，Charts.tsx 的渐变漂移属另一项既有设计问题，不在本次范围。
  it("heatColor endpoints + midpoint", () => { expect(heatColor(0)).toEqual({ bg: "rgb(246,211,203)", light: false }); expect(heatColor(0.5)).toEqual({ bg: "rgb(220,235,46)", light: false }); expect(heatColor(1)).toEqual({ bg: "rgb(46,117,117)", light: true }); });
});
