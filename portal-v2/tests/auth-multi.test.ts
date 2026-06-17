import { afterEach, describe, expect, it, vi } from "vitest";
import { checkPassword, createToken, verifyToken, userFromToken } from "@/lib/auth";

afterEach(() => vi.unstubAllEnvs());

describe("多凭据 checkPassword", () => {
  it("APP_PASSWORDS 多密码各自匹配，返回自动标签", () => {
    vi.stubEnv("APP_PASSWORDS", "pwA\npwB\npwC");
    expect(checkPassword("pwA")).toBe("用户A");
    expect(checkPassword("pwB")).toBe("用户B");
    expect(checkPassword("pwC")).toBe("用户C");
    expect(checkPassword("nope")).toBeNull();
    expect(checkPassword("")).toBeNull();
  });
  it("逗号分隔也支持", () => {
    vi.stubEnv("APP_PASSWORDS", "p1, p2 ,p3");
    expect(checkPassword("p2")).toBe("用户B");
  });
  it("向后兼容单 APP_PASSWORD", () => {
    vi.stubEnv("APP_PASSWORD", "solo");
    expect(checkPassword("solo")).toBe("用户A");
  });
  it("两者并存时取并集且不重复", () => {
    vi.stubEnv("APP_PASSWORDS", "pwA\npwB");
    vi.stubEnv("APP_PASSWORD", "pwA"); // 已存在，不重复
    expect(checkPassword("pwA")).toBe("用户A");
    expect(checkPassword("pwB")).toBe("用户B");
  });
});

describe("token 携带用户标签 + 并发", () => {
  it("createToken 写入标签，verifyToken 通过，userFromToken 取出", async () => {
    vi.stubEnv("AUTH_SECRET", "s".repeat(40));
    const tA = await createToken("用户A");
    const tB = await createToken("用户B");
    expect(await verifyToken(tA)).toBe(true);
    expect(await verifyToken(tB)).toBe(true); // 两 token 同时有效（无状态，互不踢）
    expect(userFromToken(tA)).toBe("用户A");
    expect(userFromToken(tB)).toBe("用户B");
  });
  it("伪造/篡改 token 验签失败", async () => {
    vi.stubEnv("AUTH_SECRET", "s".repeat(40));
    const t = await createToken("用户A");
    expect(await verifyToken(t.slice(0, -2) + "xx")).toBe(false);
    expect(userFromToken("garbage")).toBeNull();
  });
});
