// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import EarningsQuality from "@/components/earnings-quality/EarningsQuality";
import fixtures from "@/lib/earnings-quality/vendor/quality-fixtures.json";
let root: Root, host: HTMLDivElement;
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove();
  vi.unstubAllGlobals();
});
async function input(label: string, value: string) {
  const el = host.querySelector(`[aria-label="${label}"]`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
it("human edits preserve provenance and empty numeric fields block calculation instead of submitting zero", async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const fetcher = vi.fn(async () =>
    Response.json(
      { error: { message: "test stops before compute" } },
      { status: 422 },
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  await act(async () => root.render(<EarningsQuality />));
  expect(fetcher).not.toHaveBeenCalled();
  const run = () =>
    [...host.querySelectorAll("button")].find(
      (b) => b.textContent === "运行当前输入",
    )!;
  await input("本期经营现金流", "");
  expect(run().disabled).toBe(true);
  expect(host.querySelector('[aria-label="本期经营现金流"]')).not.toBeNull();
  await input("本期经营现金流", "88690.5");
  expect(run().disabled).toBe(false);
  await act(async () => run().click());
  const calls = fetcher.mock.calls as unknown as [string, RequestInit][];
  expect(calls).toHaveLength(1);
  expect(calls[0][0]).toBe("/api/finance/earnings-quality");
  const submitted = JSON.parse(String(calls[0][1].body));
  const source = fixtures.cases[1].input;
  expect(submitted.sources).toEqual(source.sources);
  expect(submitted.periods).toEqual(source.periods);
  expect(
    submitted.facts.find((f: { id: string }) => f.id === "aapl-2024-cfo"),
  ).toEqual({
    ...source.facts.find((f) => f.id === "aapl-2024-cfo"),
    value: 88690.5,
  });
  expect(host.querySelector("[role=alert]")?.textContent).toContain(
    "test stops before compute",
  );
});
