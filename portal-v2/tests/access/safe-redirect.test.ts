import { describe, expect, it } from "vitest";
import { safeReturnTo } from "@/lib/access/safe-redirect";

describe("safeReturnTo", () => {
  it("同源相对路径原样返回", () => {
    expect(safeReturnTo("/dcf")).toBe("/dcf");
    expect(safeReturnTo("/models/x?a=1")).toBe("/models/x?a=1");
  });
  it("协议绝对 URL → 回落 /", () => {
    expect(safeReturnTo("https://evil.com")).toBe("/");
    expect(safeReturnTo("http://evil.com/x")).toBe("/");
  });
  it("协议相对 //evil.com → 回落 /", () => {
    expect(safeReturnTo("//evil.com")).toBe("/");
    expect(safeReturnTo("/\\/evil.com")).toBe("/"); // 反斜杠变体
  });
  it("空/非字符串/非斜杠开头 → 回落 /", () => {
    expect(safeReturnTo("")).toBe("/");
    expect(safeReturnTo(null as any)).toBe("/");
    expect(safeReturnTo("dcf")).toBe("/");
  });
  it("可自定义回落值", () => {
    expect(safeReturnTo("//evil.com", "/account")).toBe("/account");
  });
});
