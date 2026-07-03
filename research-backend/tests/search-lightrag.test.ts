import { describe, expect, it } from "vitest";
import { LightRagStubProvider } from "../src/providers/search/lightrag";

describe("LightRagStubProvider", () => {
  it("v1 占位：实现 SearchProvider 且恒返回 []", async () => {
    const p = new LightRagStubProvider();
    expect(p.name).toBe("lightrag-stub");
    expect(await p.search("任何查询")).toEqual([]);
  });
});
