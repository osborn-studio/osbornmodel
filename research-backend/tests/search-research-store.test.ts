import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { ResearchStore, ResearchStoreProvider } from "../src/providers/search/research-store";
import type { SearchResult } from "../src/providers/types";

const r = (url: string, extra: Partial<SearchResult> = {}): SearchResult => ({
  title: "标题",
  url,
  snippet: "摘要",
  ...extra,
});

describe("ResearchStore", () => {
  it("ingest 2 条 → count 2；重复 url 再次 ingest → count 不变，返回新增数 0", () => {
    const store = new ResearchStore(new Database(":memory:"));
    const added = store.ingest([r("https://a.com/1"), r("https://a.com/2")], "topic-a");
    expect(added).toBe(2);
    expect(store.count()).toBe(2);
    const added2 = store.ingest([r("https://a.com/1"), r("https://a.com/2")], "topic-a");
    expect(added2).toBe(0);
    expect(store.count()).toBe(2);
  });

  it("search CJK：宁德时代 年报摘要可被找到，provider/domain 正确填充", () => {
    const store = new ResearchStore(new Database(":memory:"));
    store.ingest(
      [{ title: "宁德时代 2025 年报 摘要", url: "https://catl.com/report", snippet: "宁德时代发布2025年度报告" }],
      "宁德时代",
    );
    const out = store.search("宁德时代", 5);
    expect(out).toHaveLength(1);
    expect(out[0].provider).toBe("research-store");
    expect(out[0].domain).toBe("catl.com");
  });

  it("search EN：Tesla annual 可命中 Tesla 文档", () => {
    const store = new ResearchStore(new Database(":memory:"));
    store.ingest(
      [{ title: "Tesla Annual Report 2025", url: "https://tesla.com/ir/annual", snippet: "Tesla's annual filing summary" }],
      "Tesla",
    );
    const out = store.search("Tesla annual", 5);
    expect(out).toHaveLength(1);
    expect(out[0].url).toBe("https://tesla.com/ir/annual");
  });

  it("空库/无匹配 → []", () => {
    const store = new ResearchStore(new Database(":memory:"));
    expect(store.search("任何查询", 5)).toEqual([]);
    store.ingest([r("https://a.com/1")], "t");
    expect(store.search("完全不相关的查询词zzz", 5)).toEqual([]);
  });

  it("全部检索词过短（<3字符）→ 直接返回 [] 不抛错", () => {
    const store = new ResearchStore(new Database(":memory:"));
    store.ingest([r("https://a.com/1")], "t");
    expect(() => store.search("A B", 5)).not.toThrow();
    expect(store.search("A B", 5)).toEqual([]);
  });

  it("ingest 跳过空 url/title 的结果，且从不抛错", () => {
    const store = new ResearchStore(new Database(":memory:"));
    const added = store.ingest(
      [
        { title: "", url: "https://a.com/1", snippet: "s" },
        { title: "t", url: "", snippet: "s" },
        { title: "有效", url: "https://a.com/2", snippet: "s" },
      ],
      "t",
    );
    expect(added).toBe(1);
    expect(store.count()).toBe(1);
  });

  it("ResearchStoreProvider 满足 SearchProvider 契约", async () => {
    const store = new ResearchStore(new Database(":memory:"));
    store.ingest([{ title: "宁德时代 公告", url: "https://catl.com/x", snippet: "公告内容" }], "宁德时代");
    const provider = new ResearchStoreProvider(store);
    expect(provider.name).toBe("research-store");
    const out = await provider.search("宁德时代", { maxResults: 3 });
    expect(out).toHaveLength(1);
    expect(out[0].provider).toBe("research-store");
  });

  it("count() 反映当前文档数", () => {
    const store = new ResearchStore(new Database(":memory:"));
    expect(store.count()).toBe(0);
    store.ingest([r("https://a.com/1")], "t");
    expect(store.count()).toBe(1);
  });
});
