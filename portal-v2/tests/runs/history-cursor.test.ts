import { describe, expect, it } from "vitest";
import { decodeRunCursor, encodeRunCursor } from "@/lib/runs/history-store";

describe("run history cursor", () => {
  it("round-trips only the stable (created_at,id) tuple", () => {
    const item = {
      createdAt: "2026-08-02T12:34:56.789Z",
      id: "20000000-0000-4000-8000-000000000001",
    };
    const cursor = encodeRunCursor(item);
    expect(cursor).not.toContain(item.id);
    expect(decodeRunCursor(cursor)).toEqual(item);
  });

  it.each(["", "garbage", "e30", "eyJjcmVhdGVkQXQiOiJub3QtYS1kYXRlIiwiaWQiOiJ4In0"])(
    "rejects malformed cursor %s",
    (value) => expect(decodeRunCursor(value)).toBeNull(),
  );
});
