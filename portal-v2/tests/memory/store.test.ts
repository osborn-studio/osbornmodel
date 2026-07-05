import { describe, expect, it } from "vitest";
import { saveMemoryWith, searchMemoryWith } from "@/lib/memory/store";

function fakeClient(rows: any[] = []) {
  const inserted: any[] = [];
  return {
    inserted,
    from() {
      return {
        insert: (row: any) => { inserted.push(row); return { error: null }; },
        select: () => ({ textSearch: () => ({ order: () => ({ limit: async () => ({ data: rows, error: null }) }) }) }),
      };
    },
  } as any;
}

describe("saveMemoryWith", () => {
  it("插入带 user_id 的行；embed 返回 null → embedding 省略", async () => {
    const c = fakeClient();
    await saveMemoryWith(c, "u1", { kind: "search", title: "t", content: { text: "x" } }, async () => null);
    expect(c.inserted[0]).toMatchObject({ user_id: "u1", kind: "search", title: "t" });
    expect(c.inserted[0].embedding ?? null).toBeNull();
  });
  it("写入失败/embed 抛错 → 不抛出（非致命）", async () => {
    const bad = { from() { return { insert: () => ({ error: { message: "x" } }) }; } } as any;
    await expect(saveMemoryWith(bad, "u1", { kind: "search", title: "t", content: { text: "x" } }, async () => { throw new Error("e"); })).resolves.toBeUndefined();
  });
});

describe("searchMemoryWith", () => {
  it("FTS 检索返回本人行", async () => {
    const c = fakeClient([{ id: "a", title: "宁德时代 dcf", source_ref: "j1", created_at: "2026-07-01" }]);
    const out = await searchMemoryWith(c, "u1", "宁德时代", 5);
    expect(out).toHaveLength(1); expect(out[0].id).toBe("a");
  });
});

describe("recentMemoryWith", () => {
  it("recentMemoryWith 返回最近行", async () => {
    const { recentMemoryWith } = await import("@/lib/memory/store");
    const c = { from() { return { select: () => ({ order: () => ({ limit: async () => ({ data: [{ id: "z", title: "t", created_at: "2026-07-02" }], error: null }) }) }) }; } } as any;
    const out = await recentMemoryWith(c, "u1", 5);
    expect(out[0].id).toBe("z");
  });
});
