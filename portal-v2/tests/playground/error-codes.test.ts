import { describe, expect, it } from "vitest";
import { VALUATION_ERROR_CODES } from "@/lib/playground/types";

describe("WP-01 error code catalog", () => {
  it("has no duplicate codes", () => {
    const seen = new Set<string>();
    for (const code of VALUATION_ERROR_CODES) {
      expect(seen.has(code), `duplicate error code: ${code}`).toBe(false);
      seen.add(code);
    }
  });
  it("is non-empty and stable in length (append-only catalog)", () => {
    expect(VALUATION_ERROR_CODES.length).toBeGreaterThanOrEqual(14);
  });
});
