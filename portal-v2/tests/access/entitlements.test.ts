import { describe, expect, it } from "vitest";
import { isEntitled, type EntitlementRow } from "@/lib/access/entitlements";

const rows: EntitlementRow[] = [
  { tier: "free", resource_kind: "model", resource_id: "dcf" },
  { tier: "free", resource_kind: "skill", resource_id: "*" },
  { tier: "pro", resource_kind: "model", resource_id: "*" },
  { tier: "pro", resource_kind: "skill", resource_id: "*" },
  { tier: "admin", resource_kind: "model", resource_id: "*" },
  { tier: "admin", resource_kind: "skill", resource_id: "*" },
];

describe("isEntitled", () => {
  it("free 用户可用 model:dcf，不可用 model:pitch", () => {
    expect(isEntitled(rows, "free", "model", "dcf")).toBe(true);
    expect(isEntitled(rows, "free", "model", "pitch")).toBe(false);
  });
  it("通配符 '*' 解锁该 kind 全部资源", () => {
    expect(isEntitled(rows, "pro", "model", "pitch")).toBe(true);
    expect(isEntitled(rows, "admin", "model", "anything")).toBe(true);
  });
  it("free 用户 skill:* 可浏览任意 skill", () => {
    expect(isEntitled(rows, "free", "skill", "re.income-hold")).toBe(true);
  });
  it("kind 不匹配不越权（free 无 skill model 混淆）", () => {
    expect(isEntitled(rows, "free", "model", "re.income-hold")).toBe(false);
  });
  it("未知 tier → 一律拒绝", () => {
    expect(isEntitled(rows, "ghost", "model", "dcf")).toBe(false);
  });
});
