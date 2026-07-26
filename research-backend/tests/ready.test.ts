// RM-1: GET /ready 就绪端点 —— 无鉴权（同 /health），全部子系统就绪才 200，否则 503。
// 实际 init 顺序（src/index.ts）是全同步且 serve() 最后才 listen，
// 所以 index.ts 里 ready 标志在 serve() 后同步置 true；端点通过注入的 ready() 保持可测试。
import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { createApp } from "../src/routes";

function setup(ready?: () => boolean) {
  const db = new Db(":memory:");
  return createApp({ db, enqueue: () => {}, apiKey: "secret", ready });
}

describe("GET /ready", () => {
  it("无需鉴权；未注入 ready() 时默认就绪 → 200 {ready:true}（RM-2：默认携带 bridgeExpired:false）", async () => {
    const app = setup();
    const res = await app.request("/ready");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ready: true, bridgeExpired: false });
  });

  it("ready()=false → 503 {ready:false}", async () => {
    const app = setup(() => false);
    const res = await app.request("/ready");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ready: false, bridgeExpired: false });
  });

  it("ready 标志翻转后从 503 → 200（index.ts serve() 之后置 true 的形态）", async () => {
    let flag = false;
    const app = setup(() => flag);
    expect((await app.request("/ready")).status).toBe(503);
    flag = true;
    const res = await app.request("/ready");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ready: true, bridgeExpired: false });
  });
});
