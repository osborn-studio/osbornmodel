import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { createApp } from "../src/routes";
import type { SearchProvider } from "../src/providers/types";

function setup(opts?: { search?: SearchProvider }) {
  const db = new Db(":memory:");
  const app = createApp({ db, enqueue: () => {}, apiKey: "secret", search: opts?.search });
  return { app };
}

describe("POST /search", () => {
  it("返回搜索 provider 的结果", async () => {
    const fake: SearchProvider = {
      name: "fake",
      async search(query) {
        return [{ title: `关于${query}`, url: "https://x.com", snippet: "s" }];
      },
    };
    const { app } = setup({ search: fake });
    const res = await app.request("/search", {
      method: "POST",
      headers: { Authorization: "Bearer secret", "Content-Type": "application/json" },
      body: JSON.stringify({ query: "宁德时代" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.results).toEqual([{ title: "关于宁德时代", url: "https://x.com", snippet: "s" }]);
  });

  it("search 抛错时返回空结果（非致命）", async () => {
    const bad: SearchProvider = {
      name: "bad",
      async search() {
        throw new Error("down");
      },
    };
    const { app } = setup({ search: bad });
    const res = await app.request("/search", {
      method: "POST",
      headers: { Authorization: "Bearer secret", "Content-Type": "application/json" },
      body: JSON.stringify({ query: "x" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [] });
  });

  it("未配置 search 时返回空结果", async () => {
    const { app } = setup();
    const res = await app.request("/search", {
      method: "POST",
      headers: { Authorization: "Bearer secret", "Content-Type": "application/json" },
      body: JSON.stringify({ query: "x" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [] });
  });
});
