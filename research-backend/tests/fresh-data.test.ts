import { describe, expect, it } from "vitest";
import { buildFreshData } from "../src/fresh-data";
import type { SearchProvider } from "../src/providers/types";

const fakeSearch = (results: any[]): SearchProvider => ({ name: "fake", async search() { return results; } });

describe("buildFreshData", () => {
  it("把权威搜索结果整理为带引用的 facts", async () => {
    const search = fakeSearch([{ title: "宁德时代2025三季报", url: "https://static.cninfo.com.cn/x.PDF", snippet: "营收 2600 亿", sourceType: "authoritative", domain: "cninfo.com.cn", date: "2025-10-30" }]);
    const fd = await buildFreshData(search, { entity: "宁德时代", fields: ["财报"] });
    expect(fd.entity).toBe("宁德时代");
    expect(fd.facts.length).toBeGreaterThan(0);
    expect(fd.facts[0].source).toMatchObject({ url: "https://static.cninfo.com.cn/x.PDF", domain: "cninfo.com.cn" });
  });
  it("搜索为空 → facts 空但不抛错", async () => { const fd = await buildFreshData(fakeSearch([]), { entity: "x", fields: [] }); expect(fd.facts).toEqual([]); });
  it("搜索抛错 → facts 空（非致命）", async () => {
    const bad: SearchProvider = { name: "bad", async search() { throw new Error("down"); } };
    const fd = await buildFreshData(bad, { entity: "x", fields: [] }); expect(fd.facts).toEqual([]);
  });
});
