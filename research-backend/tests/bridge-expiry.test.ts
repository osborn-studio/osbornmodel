// RM-2 Task 4 + ADR-RM-003：SQLite 桥到期机器（代码侧）。
// 契约：bridge-expiry.json 预切换态 = {cutoverDate:null, expiryDate:null, renewedOnce:false}；
// null 日期 = 未到期；today > expiryDate（UTC 日期字符串比较）= 已到期；
// /ready 在到期后仍 200（到期不得人为制造停机），但携带 bridgeExpired:true；
// 文件被篡改/非法 → 解析抛错（启动侧 fail-closed、CI 侧红灯）。
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  daysUntilExpiry,
  isBridgeExpired,
  parseBridgeExpiry,
  type BridgeExpirySpec,
} from "../src/bridge-expiry";
import { Db } from "../src/db";
import { createApp } from "../src/routes";

const backendRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe("parseBridgeExpiry", () => {
  it("预切换态合法：全 null + renewedOnce:false", () => {
    const s = parseBridgeExpiry('{"cutoverDate":null,"expiryDate":null,"renewedOnce":false}');
    expect(s).toEqual({ cutoverDate: null, expiryDate: null, renewedOnce: false });
  });

  it("切换后态合法：ISO 日期 + 可选 renewal 块（renewal 必须伴随 renewedOnce:true）", () => {
    const s = parseBridgeExpiry(
      JSON.stringify({
        cutoverDate: "2026-08-01",
        expiryDate: "2026-12-14",
        renewedOnce: true,
        renewal: { date: "2026-10-25", reason: "RM-3 slipped", newExpiryDate: "2026-12-14" },
      }),
    );
    expect(s.expiryDate).toBe("2026-12-14");
  });

  it("非法输入全部抛错（fail-closed）：坏 JSON / 缺字段 / 坏日期格式 / renewal 与 renewedOnce 矛盾 / expiry 无 cutover", () => {
    expect(() => parseBridgeExpiry("not json")).toThrow();
    expect(() => parseBridgeExpiry('{"cutoverDate":null,"expiryDate":null}')).toThrow();
    expect(() =>
      parseBridgeExpiry('{"cutoverDate":"08/01/2026","expiryDate":null,"renewedOnce":false}'),
    ).toThrow();
    expect(() =>
      parseBridgeExpiry(
        '{"cutoverDate":"2026-08-01","expiryDate":"2026-10-30","renewedOnce":false,"renewal":{"date":"2026-10-25","reason":"x","newExpiryDate":"2026-10-30"}}',
      ),
    ).toThrow();
    expect(() =>
      parseBridgeExpiry('{"cutoverDate":null,"expiryDate":"2026-10-30","renewedOnce":false}'),
    ).toThrow();
  });
});

describe("isBridgeExpired / daysUntilExpiry", () => {
  const pre: BridgeExpirySpec = { cutoverDate: null, expiryDate: null, renewedOnce: false };
  const set: BridgeExpirySpec = { cutoverDate: "2026-08-01", expiryDate: "2026-10-30", renewedOnce: false };

  it("null 日期 = 永不到期", () => {
    expect(isBridgeExpired(pre, at("2099-01-01"))).toBe(false);
    expect(daysUntilExpiry(pre, at("2099-01-01"))).toBeNull();
  });

  it("到期日当天不算到期；次日起算到期（today > expiryDate）", () => {
    expect(isBridgeExpired(set, at("2026-10-30"))).toBe(false);
    expect(isBridgeExpired(set, at("2026-10-31"))).toBe(true);
  });

  it("daysUntilExpiry：正数=剩余天数，0=当天，负数=已超期", () => {
    expect(daysUntilExpiry(set, at("2026-10-16"))).toBe(14);
    expect(daysUntilExpiry(set, at("2026-10-30"))).toBe(0);
    expect(daysUntilExpiry(set, at("2026-11-01"))).toBe(-2);
  });
});

describe("随镜像分发的 bridge-expiry.json", () => {
  it("当前为预切换态（Gate C0 未发生）", () => {
    const raw = readFileSync(join(backendRoot, "bridge-expiry.json"), "utf8");
    const spec = parseBridgeExpiry(raw);
    expect(spec).toEqual({ cutoverDate: null, expiryDate: null, renewedOnce: false });
  });
});

describe("GET /ready 携带 bridgeExpired", () => {
  const app = (expired: () => boolean) =>
    createApp({ db: new Db(":memory:"), enqueue: () => {}, apiKey: "secret", bridgeExpired: expired });

  it("未到期：200 {ready:true, bridgeExpired:false}", async () => {
    const res = await app(() => false).request("/ready");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ready: true, bridgeExpired: false });
  });

  it("已到期：仍然 200（不得制造停机），但 bridgeExpired:true 供外部监控关键字断言", async () => {
    const res = await app(() => true).request("/ready");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ready: true, bridgeExpired: true });
  });
});
