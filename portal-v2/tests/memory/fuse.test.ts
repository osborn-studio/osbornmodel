import { describe, expect, it } from "vitest";
import { fuseRankings } from "@/lib/memory/fuse";
describe("fuseRankings (RRF)", () => {
  it("合并两路排名、去重、按融合分排序", () => {
    const fts = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const vec = [{ id: "b" }, { id: "d" }];
    const out = fuseRankings(fts, vec, 3);
    expect(out.map((x) => x.id)).toEqual(["b", "a", "d"]);
    expect(out).toHaveLength(3);
  });
  it("单路（vec 空）→ 原顺序 top-k", () => {
    expect(fuseRankings([{ id: "x" }, { id: "y" }], [], 1).map((r) => r.id)).toEqual(["x"]);
  });
});
