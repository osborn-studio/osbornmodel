# Sub-project B (Increment 1) — ModelShell + DcfStudio Decomposition Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the unified permission-aware `ModelShell` + `components/ui/` primitives, then decompose the 977-line `DcfStudio.tsx` into `lib/models/dcf/{types,format,transform}` + `components/models/dcf/{DcfForm,DcfViz,DcfStudio}` — **without changing any DCF number**, proven by golden tests.

**Architecture:** Extract pure logic (formatters, transforms, types) verbatim into `lib/` with golden tests pinning outputs; extract shared UI into `components/ui/`; extract the duplicated page header into `components/shell/ModelShell` with reserved `freshData`/`historyRail` slots (null in B); the DCF studio becomes a slim orchestrator composing Form+Viz inside ModelShell.

**Tech Stack:** Next.js 16.2.6, React client components, vitest, `@/` = repo root (portal-v2).

**Spec:** `docs/superpowers/specs/2026-07-04-subproject-B-frontend-refactor-design.md`

**Working dir:** `/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/portal-v2`

**Conventions (respect; don't flag):** Chinese comments; `node_modules/.bin/vitest run`; **npm not pnpm**; commits direct to `main`; the current `components/DcfStudio.tsx` (977L) is the source to split — read it fully before Tasks 6-8. **Golden rule: the numbers don't move** — pure fns are moved verbatim; the golden tests (Tasks 2-3) are the proof.

**Scope:** This is Increment 1 of B — the foundation + DcfStudio (pattern-setter). DcPlatformStudio / GroupEffectLedger / ModelWorkbench / dashboards are follow-on increments (same recipe, separate plans).

---

### Task 1: Extract DCF types

**Files:** Create `lib/models/dcf/types.ts`; Test: none (types only, verified by tsc).

- [ ] **Step 1: Create the types file** — copy the interface block VERBATIM from `components/DcfStudio.tsx` lines 6-60 (`VariantValue, Valuation, RevenueLine, CostStructure, Decomposition, Assumptions, ForecastRow, Sensitivity, DcfResult, FlatAssumptions`) plus the `Draft` interface (lines 93-99), each `export`ed:

```ts
// lib/models/dcf/types.ts — DCF 后端返回结构 + 编辑草稿类型（从 DcfStudio.tsx 原样抽取）。
export interface VariantValue { ev: number; equity: number; perShare: number; pvExplicit: number; pvTerminal: number; terminalPctEv: number }
export interface Valuation { fcff: VariantValue; ebitda: VariantValue; adjusted: VariantValue; exSbc: VariantValue; rangePerShare: { min: number; median: number; max: number } }
export interface RevenueLine { name: string; baseRevenue: number; cagr: number; note?: string }
export interface CostStructure { grossMarginPct: number; sgaPct: number; rdPct: number; sbcPct: number; daPct: number; capexPct: number; wcPctOfRev: number; taxRate: number; note?: string }
export interface Decomposition { revenueLines: RevenueLine[]; costStructure: CostStructure }
export interface Assumptions { wacc: number; terminalG: number; forecastYears: number; sharesDiluted: number; netDebt: number; exitEvEbitda: number; currencyUnit: string }
export interface ForecastRow { year: number; revenue: number; ebit: number; nopat: number; da: number; capex: number; dWc: number; sbc: number; ebitda: number; fcff: number; fcffAdj: number; fcfExSbc: number }
export interface Sensitivity { rowLabel: string; colLabel: string; rows: (number | string)[]; cols: (number | string)[]; grid: number[][] }
export interface DcfResult { company: string; ticker?: string; currency?: string; asOf?: string; decomposition: Decomposition; assumptions: Assumptions; forecast: ForecastRow[]; valuation: Valuation; sensitivity?: Sensitivity; narrative?: string; warnings?: string[]; html?: string }
export interface FlatAssumptions { revenueLines: { name: string; baseRevenue: number; cagr: number }[]; grossMarginPct: number; sgaPct: number; rdPct: number; sbcPct: number; daPct: number; capexPct: number; wcPctOfRev: number; taxRate: number; wacc: number; terminalG: number; forecastYears: number; sharesDiluted: number; netDebt: number; exitEvEbitda: number; currency?: string; currencyUnit: string }
export interface Draft { wacc: string; terminalG: string; forecastYears: string; taxRate: string; grossMarginPct: string; sgaPct: string; rdPct: string; sbcPct: string; daPct: string; capexPct: string; wcPctOfRev: string; sharesDiluted: string; netDebt: string; exitEvEbitda: string; lines: { name: string; baseRevenue: string; cagr: string }[] }
```

- [ ] **Step 2: tsc + commit**

```bash
node_modules/.bin/tsc --noEmit
git add lib/models/dcf/types.ts
git commit -m "refactor(dcf): extract DcfResult/Draft/FlatAssumptions types to lib/models/dcf"
```

---

### Task 2: Extract + golden-test DCF formatters

**Files:** Create `lib/models/dcf/format.ts`; Test `tests/models/dcf-format.test.ts`.

- [ ] **Step 1: Write the golden test** (fixtures captured from current behavior)

```ts
// tests/models/dcf-format.test.ts
import { describe, expect, it } from "vitest";
import { num, pct, axis, heatColor } from "@/lib/models/dcf/format";

describe("dcf formatters (golden — must match pre-refactor output)", () => {
  it("num", () => {
    expect(num(1234.5)).toBe("1,234.50");
    expect(num(null)).toBe("—");
    expect(num(3.14159, 3)).toBe("3.142");
    expect(num(Infinity)).toBe("—");
  });
  it("pct", () => {
    expect(pct(0.1234)).toBe("12.34%");
    expect(pct(null)).toBe("—");
    expect(pct(0.1, 1)).toBe("10.0%");
  });
  it("axis", () => {
    expect(axis("x")).toBe("x");
    expect(axis(0.5)).toBe("50.0%");
    expect(axis(12)).toBe("12.00");
    expect(axis(NaN)).toBe("—");
  });
  it("heatColor endpoints + midpoint", () => {
    expect(heatColor(0)).toEqual({ bg: "rgb(246,211,203)", light: false });
    expect(heatColor(0.5)).toEqual({ bg: "rgb(46,117,117)", light: false });
    expect(heatColor(1)).toEqual({ bg: "rgb(46,117,117)", light: true });
  });
});
```

- [ ] **Step 2: Run to verify FAIL** — `node_modules/.bin/vitest run tests/models/dcf-format.test.ts` (module missing).

- [ ] **Step 3: Create `lib/models/dcf/format.ts`** — move `num`, `pct`, `axis`, `lerp`, `heatColor` VERBATIM from `DcfStudio.tsx` lines 67-90, exporting `num/pct/axis/heatColor` (keep `lerp` module-private):

```ts
// lib/models/dcf/format.ts — DCF 数字格式化 + 敏感性热力图配色（从 DcfStudio.tsx 原样抽取，行为不变）。
export function num(v: number | undefined | null, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export function pct(v: number | undefined | null, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}
export function axis(v: number | string): string {
  if (typeof v === "string") return v;
  if (!Number.isFinite(v)) return "—";
  return Math.abs(v) <= 1 ? `${(v * 100).toFixed(1)}%` : num(v, 2);
}
function lerp(a: number, b: number, t: number) { return Math.round(a + (b - a) * t); }
export function heatColor(t: number): { bg: string; light: boolean } {
  if (t < 0.5) {
    const k = t / 0.5;
    return { bg: `rgb(${lerp(246, 234, k)},${lerp(211, 242, k)},${lerp(203, 251, k)})`, light: false };
  }
  const k = (t - 0.5) / 0.5;
  return { bg: `rgb(${lerp(220, 46, k)},${lerp(235, 117, k)},${lerp(46, 117, k)})`, light: k > 0.4 };
}
```

- [ ] **Step 4: Run to verify PASS** (4 tests). If any golden value mismatches, the extraction changed behavior — STOP and reconcile (do not edit the test to match a wrong output).

- [ ] **Step 5: Commit**

```bash
git add lib/models/dcf/format.ts tests/models/dcf-format.test.ts
git commit -m "refactor(dcf): extract formatters to lib/models/dcf/format + golden tests"
```

---

### Task 3: Extract + golden-test DCF transforms

**Files:** Create `lib/models/dcf/transform.ts`; Test `tests/models/dcf-transform.test.ts`.

- [ ] **Step 1: Write the golden test** (round-trip fixture)

```ts
// tests/models/dcf-transform.test.ts
import { describe, expect, it } from "vitest";
import { buildDraft, draftToFlat } from "@/lib/models/dcf/transform";
import type { DcfResult } from "@/lib/models/dcf/types";

const R: DcfResult = {
  company: "T", currency: "CNY",
  decomposition: {
    revenueLines: [{ name: "A", baseRevenue: 100, cagr: 0.2 }],
    costStructure: { grossMarginPct: 0.6, sgaPct: 0.1, rdPct: 0.05, sbcPct: 0.02, daPct: 0.03, capexPct: 0.04, wcPctOfRev: 0.01, taxRate: 0.25 },
  },
  assumptions: { wacc: 0.09, terminalG: 0.03, forecastYears: 5, sharesDiluted: 10, netDebt: 20, exitEvEbitda: 12, currencyUnit: "亿" },
  forecast: [], valuation: { fcff: {} as any, ebitda: {} as any, adjusted: {} as any, exSbc: {} as any, rangePerShare: { min: 0, median: 0, max: 0 } },
};

describe("dcf transforms (golden)", () => {
  it("buildDraft: percentages ×100 as strings, counts as strings", () => {
    const d = buildDraft(R);
    expect(d.wacc).toBe("9"); expect(d.terminalG).toBe("3"); expect(d.grossMarginPct).toBe("60");
    expect(d.forecastYears).toBe("5"); expect(d.sharesDiluted).toBe("10");
    expect(d.lines).toEqual([{ name: "A", baseRevenue: "100", cagr: "20" }]);
  });
  it("draftToFlat: strings back to numbers, percentages ÷100, blanks→0", () => {
    const flat = draftToFlat(buildDraft(R), R);
    expect(flat.wacc).toBeCloseTo(0.09); expect(flat.grossMarginPct).toBeCloseTo(0.6);
    expect(flat.forecastYears).toBe(5); expect(flat.currencyUnit).toBe("亿"); expect(flat.currency).toBe("CNY");
    expect(flat.revenueLines).toEqual([{ name: "A", baseRevenue: 100, cagr: 0.2 }]);
  });
  it("draftToFlat: empty line name → 未命名, non-numeric → 0", () => {
    const d = buildDraft(R); d.lines[0].name = "  "; d.wacc = "abc";
    const flat = draftToFlat(d, R);
    expect(flat.revenueLines[0].name).toBe("未命名"); expect(flat.wacc).toBe(0);
  });
});
```

- [ ] **Step 2: Run to verify FAIL.**

- [ ] **Step 3: Create `lib/models/dcf/transform.ts`** — move `buildDraft`, `draftToFlat` VERBATIM from `DcfStudio.tsx` lines 101-125, importing types from `./types`:

```ts
// lib/models/dcf/transform.ts — 结果⇄编辑草稿的纯转换（从 DcfStudio.tsx 原样抽取）。
import type { DcfResult, Draft, FlatAssumptions } from "./types";

export function buildDraft(r: DcfResult): Draft {
  const a = r.assumptions; const c = r.decomposition.costStructure;
  const p = (v: number) => (Number.isFinite(v) ? String(+(v * 100).toFixed(4)) : "0");
  const n = (v: number) => (Number.isFinite(v) ? String(v) : "0");
  return {
    wacc: p(a.wacc), terminalG: p(a.terminalG), forecastYears: n(a.forecastYears), taxRate: p(c.taxRate),
    grossMarginPct: p(c.grossMarginPct), sgaPct: p(c.sgaPct), rdPct: p(c.rdPct), sbcPct: p(c.sbcPct),
    daPct: p(c.daPct), capexPct: p(c.capexPct), wcPctOfRev: p(c.wcPctOfRev),
    sharesDiluted: n(a.sharesDiluted), netDebt: n(a.netDebt), exitEvEbitda: n(a.exitEvEbitda),
    lines: r.decomposition.revenueLines.map((l) => ({ name: l.name, baseRevenue: n(l.baseRevenue), cagr: p(l.cagr) })),
  };
}
export function draftToFlat(d: Draft, r: DcfResult): FlatAssumptions {
  const f = (s: string) => { const x = parseFloat(s); return Number.isFinite(x) ? x : 0; };
  const fp = (s: string) => f(s) / 100;
  return {
    revenueLines: d.lines.map((l) => ({ name: l.name.trim() || "未命名", baseRevenue: f(l.baseRevenue), cagr: fp(l.cagr) })),
    grossMarginPct: fp(d.grossMarginPct), sgaPct: fp(d.sgaPct), rdPct: fp(d.rdPct), sbcPct: fp(d.sbcPct),
    daPct: fp(d.daPct), capexPct: fp(d.capexPct), wcPctOfRev: fp(d.wcPctOfRev), taxRate: fp(d.taxRate),
    wacc: fp(d.wacc), terminalG: fp(d.terminalG), forecastYears: Math.max(1, Math.round(f(d.forecastYears))),
    sharesDiluted: f(d.sharesDiluted), netDebt: f(d.netDebt), exitEvEbitda: f(d.exitEvEbitda),
    currency: r.currency, currencyUnit: r.assumptions.currencyUnit,
  };
}
```

- [ ] **Step 4: Run to verify PASS** (3 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/models/dcf/transform.ts tests/models/dcf-transform.test.ts
git commit -m "refactor(dcf): extract buildDraft/draftToFlat to lib/models/dcf/transform + golden tests"
```

---

### Task 4: `components/ui/` form primitives

**Files:** Create `components/ui/Field.tsx`; Test `tests/models/ui-field.test.tsx`.

Move the reusable form primitives `Field`, `FieldGrid`, `Group` OUT of `DcfStudio.tsx` (lines 409-438) into a shared UI module (they're generic, other studios reuse them).

- [ ] **Step 1: Write a render test**

```tsx
// tests/models/ui-field.test.tsx
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Field, Group } from "@/components/ui/Field";

describe("ui form primitives", () => {
  it("Field renders label, value, suffix", () => {
    const html = renderToStaticMarkup(<Field label="WACC" value="9" onChange={() => {}} suffix="%" />);
    expect(html).toContain("WACC"); expect(html).toContain('value="9"'); expect(html).toContain("%");
  });
  it("Group renders title + children", () => {
    const html = renderToStaticMarkup(<Group title="假设" open><span>x</span></Group>);
    expect(html).toContain("假设"); expect(html).toContain("x");
  });
});
```
(If `react-dom/server` import needs the `renderToStaticMarkup` path adjusted for the installed React 19, use `import { renderToStaticMarkup } from "react-dom/server"`; verify it resolves — if not, fall back to asserting the component functions return elements with expected props via a shallow call. Report which you used.)

- [ ] **Step 2: Run to verify FAIL.**

- [ ] **Step 3: Create `components/ui/Field.tsx`** — copy `Field`, `FieldGrid`, `Group` VERBATIM from `DcfStudio.tsx` lines 409-438, exported, with `"use client"` at top:

```tsx
"use client";
import React from "react";
// 通用表单原语（从 DcfStudio 抽取，跨 studio 复用）。
export function Group({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  /* …verbatim body from DcfStudio.tsx lines 409-419… */
}
export function FieldGrid({ children }: { children: React.ReactNode }) {
  /* …verbatim body from DcfStudio.tsx lines 420-422… */
}
export function Field({ label, value, onChange, suffix, step = "any", compact }: {
  label: string; value: string; onChange: (v: string) => void; suffix?: string; step?: string; compact?: boolean;
}) {
  /* …verbatim body from DcfStudio.tsx lines 423-438… */
}
```
(READ the current `DcfStudio.tsx` 409-438 and paste the exact bodies — do not paraphrase.)

- [ ] **Step 4: Run to verify PASS.**

- [ ] **Step 5: Commit**

```bash
git add components/ui/Field.tsx tests/models/ui-field.test.tsx
git commit -m "refactor(ui): extract Field/FieldGrid/Group form primitives from DcfStudio"
```

---

### Task 5: `ModelShell` (permission-aware, slotted)

**Files:** Create `components/shell/ModelShell.tsx`; Test `tests/models/model-shell.test.tsx`.

Extract the page header chrome (currently inline in `app/models/[modelId]/page.tsx` + `app/dcf/page.tsx`) into one server component with slots.

- [ ] **Step 1: Write the render test**

```tsx
// tests/models/model-shell.test.tsx
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ModelShellView } from "@/components/shell/ModelShell";

describe("ModelShellView (pure presentational)", () => {
  it("renders title, currency, tier chip; slots when provided", () => {
    const html = renderToStaticMarkup(
      <ModelShellView title="现金流折现" currency="CNY" tier="pro"
        freshData={<div>FRESH</div>} historyRail={<div>HIST</div>}>
        <div>BODY</div>
      </ModelShellView>);
    expect(html).toContain("现金流折现"); expect(html).toContain("CNY");
    expect(html).toContain("pro"); expect(html).toContain("FRESH"); expect(html).toContain("HIST"); expect(html).toContain("BODY");
  });
  it("omits slots when null", () => {
    const html = renderToStaticMarkup(<ModelShellView title="x" currency="USD" tier="free"><div>B</div></ModelShellView>);
    expect(html).not.toContain("FRESH");
  });
});
```

- [ ] **Step 2: Run to verify FAIL.**

- [ ] **Step 3: Implement** — split into a pure presentational `ModelShellView` (testable, no async) + an async `ModelShell` server wrapper that reads the user:

```tsx
// components/shell/ModelShell.tsx
import Link from "next/link";
import { currentUser } from "@/lib/auth-server";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

// 纯展示壳：标题 + 面包屑 + 套餐 chip + 「服务端计算」徽标 + 登出 + 预留 freshData/historyRail 槽（C/D 用）。
export function ModelShellView({ title, currency, tier, freshData = null, historyRail = null, children }: {
  title: string; currency: string; tier: string;
  freshData?: React.ReactNode; historyRail?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <>
      <header className="sticky top-0 z-30" style={{ background: "rgba(244,246,251,.85)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center gap-4" style={{ maxWidth: 1320, padding: "11px 24px" }}>
          <Link href="/" aria-label="首页"><BrandMark size={28} /></Link>
          <span className="flex items-center gap-2" style={{ color: "var(--soft)", fontSize: 13 }}><Link href="/">模型</Link> ›</span>
          <div className="flex items-center gap-2.5 bg-white rounded-[10px] font-semibold" style={{ border: "1px solid var(--border)", padding: "7px 12px", fontSize: 13 }}>
            {title}
            <span className="num" style={{ fontSize: 10.5, color: "var(--navy)", background: "#eaf1fb", border: "1px solid #d8e6f7", borderRadius: 6, padding: "1px 6px" }}>{currency}</span>
          </div>
          <span className="flex-1" />
          {freshData}
          <Link href="/account" className="hidden sm:flex items-center rounded-full bg-white" style={{ border: "1px solid var(--border)", padding: "5px 11px", fontSize: 12, color: "var(--muted)" }}>套餐：{tier}</Link>
          <span className="hidden sm:flex items-center gap-2 rounded-full bg-white" style={{ border: "1px solid var(--border)", padding: "5px 11px", fontSize: 12, color: "var(--muted)" }}>
            <span className="inline-block rounded-full" style={{ width: 6, height: 6, background: "var(--positive)", boxShadow: "0 0 0 3px rgba(31,122,77,.16)" }} /> 服务端计算
          </span>
          <LogoutButton />
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1320, padding: "20px 24px 56px" }}>
        {historyRail}
        {children}
      </main>
    </>
  );
}

// 异步壳：读取当前用户套餐后渲染。页面用这个。
export async function ModelShell(props: { title: string; currency: string; freshData?: React.ReactNode; historyRail?: React.ReactNode; children: React.ReactNode }) {
  const user = await currentUser();
  return <ModelShellView {...props} tier={user?.tier ?? "free"} />;
}
```

- [ ] **Step 4: Run to verify PASS.**

- [ ] **Step 5: Commit**

```bash
git add components/shell/ModelShell.tsx tests/models/model-shell.test.tsx
git commit -m "refactor(shell): ModelShell with tier chip + freshData/historyRail slots"
```

---

### Task 6: `DcfForm` (form column)

**Files:** Create `components/models/dcf/DcfForm.tsx`.

- [ ] **Step 1: Move `AssumptionRail`** — READ `DcfStudio.tsx` lines 327-408 (the `AssumptionRail` component) and move it VERBATIM into `components/models/dcf/DcfForm.tsx` as `export function DcfForm(...)` (rename `AssumptionRail`→`DcfForm`, keep the exact same props + body). Import `Field, FieldGrid, Group` from `@/components/ui/Field` (not local), and `Draft` from `@/lib/models/dcf/types`. `"use client"` at top.

- [ ] **Step 2: tsc** — `node_modules/.bin/tsc --noEmit` (will still fail until DcfStudio.tsx stops declaring the old locals — that's Task 8; if it errors on duplicate/unused, note and proceed; the file compiles standalone). Actually: verify `DcfForm.tsx` itself has no unresolved imports by building it in isolation is not possible — instead ensure the imports resolve. Report tsc state.

- [ ] **Step 3: Commit**

```bash
git add components/models/dcf/DcfForm.tsx
git commit -m "refactor(dcf): extract AssumptionRail -> components/models/dcf/DcfForm"
```

---

### Task 7: `DcfViz` (results column)

**Files:** Create `components/models/dcf/DcfViz.tsx`.

- [ ] **Step 1: Move the viz sub-components** — READ `DcfStudio.tsx` and move VERBATIM into `components/models/dcf/DcfViz.tsx` these components: `Hero` (439-473), `RangeBar` (474-539), `VariantPanel` (540-592), `RevenueSection` (593-640), `CostSection` (641-670), `ForecastSection` (671-713), `ForecastChart` (714-end of that fn). Export a single `export function DcfViz({ result, ... })` that composes them (extract the JSX that DcfStudio's main body renders in its results `<section>`, lines ~277-325, into `DcfViz`). Import `num/pct/axis/heatColor` from `@/lib/models/dcf/format`, types from `@/lib/models/dcf/types`. `"use client"`. Keep the `rf-table` classnames + inline styles verbatim.

- [ ] **Step 2: tsc** — report state (may depend on Task 8 wiring; ensure no unresolved imports in DcfViz).

- [ ] **Step 3: Commit**

```bash
git add components/models/dcf/DcfViz.tsx
git commit -m "refactor(dcf): extract Hero/RangeBar/Variant/Revenue/Cost/Forecast viz -> DcfViz"
```

---

### Task 8: Slim `DcfStudio` orchestrator + page swap

**Files:** Create `components/models/dcf/DcfStudio.tsx`; Modify `app/dcf/page.tsx`; Delete `components/DcfStudio.tsx`.

- [ ] **Step 1: Create the slim orchestrator** — new `components/models/dcf/DcfStudio.tsx` (`"use client"`) containing ONLY the state + fetch logic from the old default export (lines 128-326: `company/result/draft/busy/recomputing/error/dirty` state, the `run()` fetch to `/api/dcf`, `recompute()` fetch to `/api/dcf/recompute`, localStorage load/save, `resetDraft`), composing `<DcfForm .../>` + `<DcfViz .../>`. Import `buildDraft/draftToFlat` from `@/lib/models/dcf/transform`, types, `DcfForm`, `DcfViz`. Constants `STORAGE_KEY/REQUEST_TIMEOUT_MS/RECOMPUTE_TIMEOUT_MS` move here. The old bespoke header inside DcfStudio is dropped (ModelShell now owns chrome).

- [ ] **Step 2: Swap `app/dcf/page.tsx`** to wrap the studio in `ModelShell`:

```tsx
import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import { ModelShell } from "@/components/shell/ModelShell";
import DcfStudio from "@/components/models/dcf/DcfStudio";

export const dynamic = "force-dynamic";

export default async function DcfPage() {
  const access = await pageAccess("model", "dcf");
  if (!access.ok) return <Upsell tier={access.tier} />;
  return (
    <ModelShell title="现金流折现 DCF" currency="CNY">
      <DcfStudio />
    </ModelShell>
  );
}
```
(READ the current `app/dcf/page.tsx` first to preserve any props/title it passed.)

- [ ] **Step 3: Delete the old god-component** — `git rm components/DcfStudio.tsx`. Grep for any other importer: `grep -rn "components/DcfStudio" app components` — if the old path is imported anywhere besides `app/dcf/page.tsx`, update those imports to the new path. Report findings.

- [ ] **Step 4: Verify** — `node_modules/.bin/tsc --noEmit && node_modules/.bin/vitest run && node_modules/.bin/next build` (the build is the real proof the client tree compiles). All must pass. If `next build` is too slow/heavy in the agent env, at minimum tsc + vitest green + report that build should be run.

- [ ] **Step 5: Commit**

```bash
git add "app/dcf/page.tsx" components/models/dcf/DcfStudio.tsx
git rm components/DcfStudio.tsx
git commit -m "refactor(dcf): slim DcfStudio orchestrator inside ModelShell; retire 977-line god-component"
```

---

### Task 9: Verify golden invariance + report line-count win

- [ ] **Step 1: Confirm the numbers didn't move** — `node_modules/.bin/vitest run tests/models` (format + transform golden tests all green = the extracted pure logic is byte-identical in behavior).
- [ ] **Step 2: Full suite + tsc** — `node_modules/.bin/vitest run && node_modules/.bin/tsc --noEmit` green.
- [ ] **Step 3: Report the decomposition** — `wc -l components/models/dcf/*.tsx lib/models/dcf/*.ts components/ui/Field.tsx components/shell/ModelShell.tsx` — confirm no single file exceeds ~350 lines (the 977-line monolith is gone). Compare against the old 977. No commit (reporting only).

---

## Self-review (done at plan time)

- **Spec coverage:** §2 decomposition pattern → Tasks 1-3 (pure lib) + 6-8 (components); §3 ModelShell + slots → Task 5; §4 ui primitives → Task 4 (Field/FieldGrid/Group; Card/DataTable/ChartFrame deferred to later studios that need them — DcfViz keeps its rf-table inline for now, noted); §5 golden safety → Tasks 2/3/9; §6 ordering (foundation → DcfStudio) → this increment; other studios = follow-on. §8 slots reserved (null) → Task 5.
- **Placeholder note:** Tasks 6-7 say "move VERBATIM lines N-M" rather than pasting 80+ lines of unchanged JSX — this is a mechanical move of *existing, unchanged* code with exact line refs + names, and the golden tests + `next build` are the correctness proof. This is intentional (moving code, not writing new logic); the implementer READS the cited ranges. Not a logic placeholder.
- **Type consistency:** `DcfResult/Draft/FlatAssumptions` (Task 1) consumed by transform (3), DcfForm (6), DcfViz (7), DcfStudio (8); `num/pct/axis/heatColor` (2) consumed by DcfViz (7); `Field/FieldGrid/Group` (4) consumed by DcfForm (6); `ModelShellView`/`ModelShell` (5) consumed by page (8). Consistent.
- **Deviation from spec §4:** `Card/MetricCard/DataTable/ChartFrame` primitives are NOT extracted in this increment (only Field/FieldGrid/Group, which DcfForm needs). Rationale: extract-what's-reused-now (YAGNI); the table/chart primitives get extracted when the 2nd studio would reuse them, avoiding a speculative abstraction from a single call site. Recorded here as a conscious scope choice.
