import { describe, expect, it } from "vitest";
import { dedupe, hostnameOf, isAuthoritative, rerank } from "../src/providers/search/authoritative";
import type { SearchResult } from "../src/providers/types";

const r = (url: string, title = url): SearchResult => ({ title, url, snippet: "" });

describe("hostnameOf", () => {
  it("提取主机名并去 www", () => {
    expect(hostnameOf("https://www.sec.gov/x?a=1")).toBe("sec.gov");
    expect(hostnameOf("not a url")).toBe("");
  });
});

describe("isAuthoritative", () => {
  it("命中权威域名（含子域）", () => {
    expect(isAuthoritative("sec.gov")).toBe(true);
    expect(isAuthoritative("filings.sec.gov")).toBe(true);
    expect(isAuthoritative("www.cninfo.com.cn")).toBe(true);
    expect(isAuthoritative("example.com")).toBe(false);
    expect(isAuthoritative("notsec.gov.example.com")).toBe(false);
  });
});

describe("rerank", () => {
  it("权威源浮顶、打 tag、非权威保持相对顺序", () => {
    const out = rerank([r("https://blog.example.com/a"), r("https://sec.gov/10k"), r("https://news.example.com/b")]);
    expect(out[0].url).toBe("https://sec.gov/10k");
    expect(out[0].sourceType).toBe("authoritative");
    expect(out[0].domain).toBe("sec.gov");
    expect(out.map((x) => x.url).slice(1)).toEqual(["https://blog.example.com/a", "https://news.example.com/b"]);
    expect(out[1].sourceType).toBeUndefined(); // 不覆盖非权威结果的既有分类
  });
});

describe("dedupe", () => {
  it("按归一化 URL 去重（去 hash 与 utm_*），保留先出现的", () => {
    const out = dedupe([
      r("https://a.com/p?utm_source=x&id=1", "first"),
      r("https://a.com/p?id=1#frag", "dup"),
      r("https://a.com/q", "other"),
    ]);
    expect(out.map((x) => x.title)).toEqual(["first", "other"]);
  });

  it("www 与裸域视为同一 URL", () => {
    const out = dedupe([r("https://www.sec.gov/x", "first"), r("https://sec.gov/x", "dup")]);
    expect(out.map((x) => x.title)).toEqual(["first"]);
  });
});
