import { describe, expect, it } from "vitest";
import { EdgarProvider } from "../src/providers/search/edgar";

type FetchFn = typeof globalThis.fetch;
const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const HIT = {
  _id: "0001318605-25-000004:tsla-20241231.htm",
  _source: {
    ciks: ["0001318605"],
    display_names: ["Tesla, Inc.  (TSLA)  (CIK 0001318605)"],
    file_date: "2025-01-30",
    period_ending: "2024-12-31",
    root_forms: ["10-K"],
    file_type: "10-K",
  },
};

describe("EdgarProvider.search", () => {
  it("请求 efts.sec.gov/LATEST/search-index 带 q 与 User-Agent，映射结果字段与 URL 构造", async () => {
    const fetchFn: FetchFn = async (url, init) => {
      const u = String(url);
      expect(u).toContain("https://efts.sec.gov/LATEST/search-index");
      expect(u).toContain("q=Tesla+10-K");
      expect((init!.headers as Record<string, string>)["User-Agent"]).toBe("OsbornResearch admin@osbornmodel.com");
      return jsonRes({ hits: { total: { value: 1 }, hits: [HIT] } });
    };
    const p = new EdgarProvider(fetchFn);
    const out = await p.search("Tesla 10-K", { maxResults: 3 });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      sourceType: "authoritative",
      provider: "edgar",
      date: "2025-01-30",
      domain: "sec.gov",
      title: "Tesla, Inc.  (TSLA)  (CIK 0001318605) 10-K 2025-01-30",
      url: "https://www.sec.gov/Archives/edgar/data/1318605/000131860525000004/tsla-20241231.htm",
    });
    expect(out[0].snippet).toContain("Tesla, Inc.  (TSLA)  (CIK 0001318605)");
    expect(out[0].snippet).toContain("10-K");
  });

  it("forms 传入时拼到查询参数上", async () => {
    const fetchFn: FetchFn = async (url) => {
      expect(String(url)).toContain("forms=10-K%2C10-Q%2C8-K%2C20-F");
      return jsonRes({ hits: { total: { value: 0 }, hits: [] } });
    };
    const p = new EdgarProvider(fetchFn);
    await p.search("Tesla", { forms: ["10-K", "10-Q", "8-K", "20-F"] } as never);
  });

  it("非 2xx 抛错（edgar 前缀）", async () => {
    const p = new EdgarProvider((async () => new Response("nope", { status: 429 })) as FetchFn);
    await expect(p.search("q")).rejects.toThrow(/edgar 429/);
  });

  it("空 hits → []", async () => {
    const p = new EdgarProvider((async () => jsonRes({ hits: { total: { value: 0 }, hits: [] } })) as FetchFn);
    expect(await p.search("nothing")).toEqual([]);
  });

  it("hits 字段缺失（未定义）→ []", async () => {
    const p = new EdgarProvider((async () => jsonRes({})) as FetchFn);
    expect(await p.search("nothing")).toEqual([]);
  });
});
