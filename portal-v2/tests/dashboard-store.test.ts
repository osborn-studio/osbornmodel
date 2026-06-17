import { afterEach, describe, expect, it, vi } from "vitest";
import { loadJSON, saveJSON, clearJSON } from "@/lib/dashboard-store";

/** 用最小的内存版 localStorage + window 模拟浏览器环境（vitest 默认 node 环境无 window）。 */
function mockBrowser() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  vi.stubGlobal("window", { localStorage });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("dashboard-store", () => {
  it("无 window 时返回默认值（SSR 安全）", () => {
    const fallback = { a: 1 };
    expect(loadJSON("k", fallback)).toEqual(fallback);
    // saveJSON / clearJSON 在无 window 时不应抛错
    expect(() => saveJSON("k", { a: 2 })).not.toThrow();
    expect(() => clearJSON("k")).not.toThrow();
  });

  it("save 后 load 能往返读回", () => {
    mockBrowser();
    saveJSON("rf_test", { x: 10, y: "hi" });
    expect(loadJSON("rf_test", { x: 0, y: "" })).toEqual({ x: 10, y: "hi" });
  });

  it("无存档时返回默认值", () => {
    mockBrowser();
    expect(loadJSON("missing", { n: 7 })).toEqual({ n: 7 });
  });

  it("脏数据（非法 JSON）回退默认值", () => {
    const store = mockBrowser();
    store.set("rf_bad", "{not json");
    expect(loadJSON("rf_bad", { ok: true })).toEqual({ ok: true });
  });

  it("与默认值浅合并：补齐新增字段", () => {
    const store = mockBrowser();
    store.set("rf_merge", JSON.stringify({ a: 1 }));
    expect(loadJSON("rf_merge", { a: 0, b: 2 })).toEqual({ a: 1, b: 2 });
  });

  it("clearJSON 后再 load 返回默认值", () => {
    mockBrowser();
    saveJSON("rf_clr", { v: 1 });
    clearJSON("rf_clr");
    expect(loadJSON("rf_clr", { v: 99 })).toEqual({ v: 99 });
  });
});
