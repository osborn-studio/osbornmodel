import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { calculate, sampleInput, InputSchema } from "@/lib/finance-kernels/trading-comps/index";
import { inputCSV, parseCSV, outputCSV } from "@/lib/finance-kernels/trading-comps/csv";
import manifest from "@/lib/finance-kernels/trading-comps/manifest.json";
const sample = () => structuredClone(sampleInput);
describe("F1 independent golden vectors", () => {
  it("group A: source fixture hand arithmetic; round only final values", () => {
    const r = calculate(sample());
    expect(r.peers.map(p => p.enterprise_value)).toEqual([115, 160, 197]);
    expect(r.statistics.ev_to_ebitda_ltm).toEqual({ count: 3, min: 5.75, p25: 6.6635, median: 7.5769, p75: 8.7885, max: 10 });
    expect(r.peers[0].multiples).toEqual({ ev_to_revenue_ltm: 1.15, ev_to_ebitda_ltm: 5.75, ev_to_revenue_ntm: 0.9583, ev_to_ebitda_ntm: 4.7917 });
  });
  it("group B: independent round-number bridge vector; even median and singleton", () => {
    const s = sample(); s.peers = [100, 200, 300, 400].map((ev, i) => ({ ...s.peers[0], ticker: `B${i}`, share_price: ev / 10, diluted_shares: 10, debt: 20, cash: 30, minority_interest: 5, preferred_stock: 5, revenue_ltm: 100, ebitda_ltm: 10, revenue_ntm: 200, ebitda_ntm: 20 }));
    const r = calculate(s);
    expect(r.peers.map(p => p.enterprise_value)).toEqual([100, 200, 300, 400]);
    expect(r.statistics.ev_to_ebitda_ltm).toEqual({ count: 4, min: 10, p25: 17.5, median: 25, p75: 32.5, max: 40 });
    expect(r.statistics.ev_to_ebitda_ntm).toEqual({ count: 4, min: 5, p25: 8.75, median: 12.5, p75: 16.25, max: 20 });
    s.peers = s.peers.slice(0, 1); expect(calculate(s).statistics.ev_to_ebitda_ltm).toEqual({ count: 1, min: 10, p25: 10, median: 10, p75: 10, max: 10 });
  });
  it.each([
    ["ebitda_ltm", -2, "ebitda_ltm"], ["ebitda_ntm", 0, "ebitda_ntm"], ["ebitda_ltm", null, "missing"],
    ["debt", null, "net debt"], ["cash", null, "net debt"], ["currency", "EUR", "currency"],
    ["unit", "thousand", "unit"], ["as_of", "", "as_of"], ["ltm_period", "", "ltm_period"],
    ["ntm_period", "LTM-2026Q2", "ntm_period"], ["source_document_ids", [], "MISSING_SOURCE"],
  ])("excludes %s=%s without fabrication", (field, value, reason) => {
    const s = sample(); Object.assign(s.peers[0], { [field]: value });
    const r = calculate(s); expect(r.peers.map(p => p.ticker)).not.toContain("AAA"); expect(r.gaps.join()).toContain(reason);
  });
  it("empty/all excluded block; methodology and fact edits change outputs", () => {
    const s = sample(); expect(calculate({ ...s, peers: [] }).status).toBe("blocked");
    expect(calculate({ ...s, currency: "EUR" }).status).toBe("blocked");
    const first = calculate(s); s.peers[0].share_price = 20;
    expect(calculate(s).peers[0].enterprise_value).toBe(215);
    s.peers[1].comparable = false; expect(calculate(s).statistics).not.toEqual(first.statistics);
    expect(calculate({ ...s, decimals: 0 }).peers[0].multiples.ev_to_ebitda_ltm).toBe(11);
    expect(calculate({ ...s, period_basis: { ...s.period_basis, ntm: "NTM-2028Q2" } }).status).toBe("blocked");
  });
  it("rejects nonfinite, duplicate, unknown and oversized data", () => {
    const s = sample();
    for (const input of [{ ...s, owner: "B" }, { ...s, peers: Array(101).fill(s.peers[0]) }, { ...s, peers: [s.peers[0], s.peers[0]] }, { ...s, as_of: "2026-02-30" }]) expect(InputSchema.safeParse(input).success).toBe(false);
    s.peers[0].debt = Infinity; expect(() => calculate(s)).toThrow();
  });
  it("validates extracted kernel text limits at the adapter boundary", () => {
    const s = sample();
    expect(InputSchema.safeParse({ ...s, period_basis: { ltm: "x".repeat(41), ntm: "NTM" } }).success).toBe(false);
    for (const field of ["ticker", "ltm_period", "ntm_period"]) {
      const peers = [{ ...s.peers[0], [field]: "x".repeat(field === "ticker" ? 31 : 41) }];
      expect(InputSchema.safeParse({ ...s, peers }).success).toBe(false);
    }
  });
});
describe("CSV and pinned extraction", () => {
  it("round-trips standard RFC CSV and preserves missing facts", () => {
    const s = sample(); s.peers[0].name = 'Comma, quote " and\nnewline'; s.peers[0].debt = null;
    expect(parseCSV(inputCSV(s))).toEqual(s.peers);
    expect(() => parseCSV('"unterminated')).toThrow();
    expect(() => parseCSV("x".repeat(131073))).toThrow();
    expect(() => parseCSV(inputCSV(s).replace("share_price", "wrong"))).toThrow();
    expect(() => parseCSV(inputCSV(s).replace('"null"', '"null"') + '\nwrong')).toThrow();
  });
  it("exports same normalized inputs/outputs, escapes formulas, identifies run", () => {
    const s = sample(); s.peers[0].name = "=HYPERLINK(1)";
    const csv = outputCSV("run-A", s, calculate(s)); expect(csv).toContain("run-A"); expect(csv).toContain("'=HYPERLINK"); expect(csv).toContain('"115"'); expect(csv).toContain("excluded");
  });
  it("pins deployable files and source SHA independently of local paths", () => {
    const hash = createHash("sha256");
    for (const file of manifest.files) { hash.update(file + "\0"); hash.update(readFileSync(new URL(`../../lib/finance-kernels/trading-comps/${file}`, import.meta.url))); hash.update("\0"); }
    expect(`sha256:${hash.digest("hex")}`).toBe(manifest.digest);
    expect(manifest.sourceCommit).toBe("49c72dd654204251a38de06cdd85e84dde2b287d");
  });
});
