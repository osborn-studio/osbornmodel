import { describe, expect, it } from "vitest";
import type { SearchProvider, SearchResult } from "../src/providers/types";

describe("search types", () => {
  it("SearchResult accepts optional metadata and stays backward compatible", () => {
    const legacy: SearchResult = { title: "t", url: "https://a", snippet: "s" };
    const rich: SearchResult = {
      title: "t", url: "https://sec.gov/x", snippet: "s",
      sourceType: "authoritative", date: "2026-07-01", domain: "sec.gov", provider: "brave-web",
    };
    expect(legacy.sourceType).toBeUndefined();
    expect(rich.sourceType).toBe("authoritative");
  });
  it("SearchProvider.search accepts an optional intent", async () => {
    const p: SearchProvider = {
      name: "fake",
      async search(_q, opts) {
        expect(opts?.intent).toBe("news");
        return [];
      },
    };
    await p.search("q", { intent: "news", maxResults: 3 });
  });
});
