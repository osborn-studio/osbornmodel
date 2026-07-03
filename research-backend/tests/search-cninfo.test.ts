import { describe, expect, it } from "vitest";
import { CninfoProvider } from "../src/providers/search/cninfo";

type FetchFn = typeof globalThis.fetch;
const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const ANN = {
  secCode: "300750",
  secName: "宁德时代",
  announcementTitle: "宁德时代关于2025年度报告的公告",
  announcementTime: 1782472587000,
  adjunctUrl: "finalpage/2026-06-26/1225392394.PDF",
  adjunctType: "PDF",
};

describe("CninfoProvider.search", () => {
  it("POST hisAnnouncement/query 带表单体与 User-Agent，映射字段与 URL 构造", async () => {
    const fetchFn: FetchFn = async (url, init) => {
      expect(String(url)).toBe("http://www.cninfo.com.cn/new/hisAnnouncement/query");
      expect(init!.method).toBe("POST");
      const headers = init!.headers as Record<string, string>;
      expect(headers["User-Agent"]).toBe("Mozilla/5.0");
      expect(headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
      const body = String(init!.body);
      expect(body).toContain("pageNum=1");
      expect(body).toContain("pageSize=5");
      expect(body).toContain("column=szse");
      expect(body).toContain("tabName=fulltext");
      expect(body).toContain(`searchkey=${encodeURIComponent("宁德时代")}`);
      expect(body).toContain("sortName=time");
      expect(body).toContain("sortType=desc");
      return jsonRes({ totalAnnouncement: 1, announcements: [ANN] });
    };
    const p = new CninfoProvider(fetchFn);
    const out = await p.search("宁德时代", { maxResults: 5 });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      title: "宁德时代关于2025年度报告的公告",
      url: "https://static.cninfo.com.cn/finalpage/2026-06-26/1225392394.PDF",
      snippet: "宁德时代(300750) 公告",
      sourceType: "authoritative",
      provider: "cninfo",
      domain: "static.cninfo.com.cn",
      date: new Date(1782472587000).toISOString().slice(0, 10),
    });
  });

  it("非 2xx 抛错（cninfo 前缀）", async () => {
    const p = new CninfoProvider((async () => new Response("nope", { status: 500 })) as FetchFn);
    await expect(p.search("q")).rejects.toThrow(/cninfo 500/);
  });

  it("announcements 为空 → []", async () => {
    const p = new CninfoProvider((async () => jsonRes({ totalAnnouncement: 0, announcements: [] })) as FetchFn);
    expect(await p.search("nothing")).toEqual([]);
  });

  it("announcements 字段缺失（未定义）→ []", async () => {
    const p = new CninfoProvider((async () => jsonRes({})) as FetchFn);
    expect(await p.search("nothing")).toEqual([]);
  });
});
