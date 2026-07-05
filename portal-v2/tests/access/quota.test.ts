import { describe, expect, it } from "vitest";
import { searchLimit, checkQuota } from "@/lib/access/quota";

describe("search quota", () => {
  it("每档上限", () => {
    expect(searchLimit("free")).toBe(20);
    expect(searchLimit("pro")).toBe(500);
    expect(searchLimit("admin")).toBe(Infinity);
  });

  it("checkQuota: 达到上限拒绝", () => {
    expect(checkQuota(19, "free")).toBe(true);
    expect(checkQuota(20, "free")).toBe(false);
    expect(checkQuota(9999, "admin")).toBe(true);
  });
});
