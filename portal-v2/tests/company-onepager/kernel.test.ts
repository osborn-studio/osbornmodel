import { expect, it } from "vitest";
import { InputSchema, calculate, sampleInput } from "@/lib/finance-kernels/company-onepager";
it("renders exact synthetic observations with row provenance and draft status", () => {
  const r = calculate(sampleInput);
  expect(r.html).toContain("120"); expect(r.html).toContain("/key_metrics/0/observation");
  expect(r.document.trade_action).toBe("none"); expect(r.html).toContain("draft");
});
it("accepts edited facts and missing valuation without inventing values", () => {
  const input = structuredClone(sampleInput); input.company.name = "User Company"; input.key_metrics[0].observation.value = 87; input.valuation = [];
  const r = calculate(input); expect(r.html).toContain("87"); expect(r.document.valuation_status).toBe("unavailable");
});
it("requires entity, real as-of, registered sources and bounded content", () => {
  for (const patch of [{ company: { name: "", ticker: "A" } }, { as_of: "2026-02-30" }, { sources: [] }, { sources: undefined }, { audience: "x".repeat(81) }, { owner: "B" }])
    expect(InputSchema.safeParse({ ...sampleInput, ...patch }).success).toBe(false);
  const s = structuredClone(sampleInput); s.key_metrics[0].observation.source_document_ids = [];
  expect(InputSchema.safeParse(s).success).toBe(false);
});
it("escapes unsafe HTML and locates digits in narrative input rows too", () => {
  const s = structuredClone(sampleInput); s.summary.text = '<img src=x onerror=alert(1)> revenue 123';
  const html = calculate(s).html;
  expect(html).not.toContain("<img"); expect(html).toContain("&lt;img"); expect(html).toContain("/summary");
});
it("rejects future observations, unknown sources, duplicate labels and over-budget layout", () => {
  const s = structuredClone(sampleInput);
  s.key_metrics[0].observation.as_of = "2026-09-02";
  expect(InputSchema.safeParse(s).success).toBe(false);
  s.key_metrics[0].observation.as_of = s.as_of; s.summary.source_document_ids = ["missing"];
  expect(InputSchema.safeParse(s).success).toBe(false);
  s.summary.source_document_ids = sampleInput.summary.source_document_ids;
  s.key_metrics = [s.key_metrics[0], s.key_metrics[0]];
  expect(InputSchema.safeParse(s).success).toBe(false);
  const long = structuredClone(sampleInput);
  long.catalysts = Array.from({ length: 3 }, () => ({ ...long.catalysts[0], text: "X\n".repeat(100) }));
  expect(InputSchema.safeParse(long).success).toBe(false);
});
it("every observation has its exact input row, unit, period, basis and source in the HTML", () => {
  const html = calculate(sampleInput).html;
  for (const group of ["key_metrics", "valuation"] as const) for (const [i, metric] of sampleInput[group].entries()) {
    expect(html).toContain("/" + group + "/" + i + "/observation");
    expect(html).toContain(String(metric.observation.value));
    for (const value of [metric.observation.unit, metric.observation.period, metric.observation.basis, ...metric.observation.source_document_ids]) expect(html).toContain(value);
  }
});
