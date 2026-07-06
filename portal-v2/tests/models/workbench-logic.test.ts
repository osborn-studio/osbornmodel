import { describe, expect, it } from "vitest";
import type { InputField } from "@/lib/engine/types";
import { initialValues, higherIsBetter, formatDelta } from "@/lib/models/workbench/logic";

describe("workbench logic (golden — must match pre-refactor ModelWorkbench.tsx 行为)", () => {
  describe("initialValues", () => {
    it("把 InputField[] 映射为 key→default 的 Vals", () => {
      const inputs: InputField[] = [
        { key: "irr_target", label: "目标 IRR", type: "percent", default: 0.12, group: "假设" },
        { key: "hold_years", label: "持有年限", type: "number", default: 5, group: "假设" },
        { key: "currency_mode", label: "币种", type: "select", default: "USD", group: "假设" },
      ];
      expect(initialValues(inputs)).toEqual({
        irr_target: 0.12,
        hold_years: 5,
        currency_mode: "USD",
      });
    });

    it("空数组返回空对象", () => {
      expect(initialValues([])).toEqual({});
    });
  });

  describe("higherIsBetter", () => {
    it("成本/投入/负债类字段越高越差 → false", () => {
      expect(higherIsBetter("acq_total_cost")).toBe(false);
      expect(higherIsBetter("capex_total")).toBe(false);
      expect(higherIsBetter("loan_amount")).toBe(false);
      expect(higherIsBetter("debt_balance")).toBe(false);
      expect(higherIsBetter("financing_fee")).toBe(false);
      expect(higherIsBetter("wacc")).toBe(false);
      expect(higherIsBetter("payback_period")).toBe(false);
      expect(higherIsBetter("hold_years")).toBe(false);
    });

    it("equity 投入类(非 value/multiple/moic/per_share)越高越差 → false", () => {
      expect(higherIsBetter("equity_invested")).toBe(false);
      expect(higherIsBetter("equity_required")).toBe(false);
    });

    it("equity_value / equity_multiple / moic / per_share 例外 → true", () => {
      expect(higherIsBetter("equity_value")).toBe(true);
      expect(higherIsBetter("equity_multiple")).toBe(true);
      expect(higherIsBetter("equity_moic")).toBe(true);
      expect(higherIsBetter("equity_per_share")).toBe(true);
    });

    it("默认(IRR/MOIC/YoC/NOI 等)越高越好 → true", () => {
      expect(higherIsBetter("project_irr")).toBe(true);
      expect(higherIsBetter("project_moic")).toBe(true);
      expect(higherIsBetter("stab_yoc")).toBe(true);
      expect(higherIsBetter("noi")).toBe(true);
    });

    it("大小写不敏感", () => {
      expect(higherIsBetter("WACC")).toBe(false);
      expect(higherIsBetter("Project_IRR")).toBe(true);
    });
  });

  describe("formatDelta", () => {
    it("pct 格式:正值 → +x.x pp", () => {
      expect(formatDelta(0.034, "pct", "USD")).toBe("+3.4 pp");
    });
    it("pct 格式:负值 → −x.x pp", () => {
      expect(formatDelta(-0.021, "pct", "USD")).toBe("−2.1 pp");
    });
    it("pct 格式:零值 → ±0.0 pp", () => {
      expect(formatDelta(0, "pct", "USD")).toBe("±0.0 pp");
    });
    it("x 格式:正值 → +x.xx×", () => {
      expect(formatDelta(0.15, "x", "USD")).toBe("+0.15×");
    });
    it("x 格式:负值 → −x.xx×", () => {
      expect(formatDelta(-0.5, "x", "USD")).toBe("−0.50×");
    });
    it("currency 格式:委托 formatValue 格式化绝对值并加符号", () => {
      const positive = formatDelta(125000, "currency", "USD");
      expect(positive.startsWith("+")).toBe(true);
      const negative = formatDelta(-125000, "currency", "USD");
      expect(negative.startsWith("−")).toBe(true);
    });
    it("number 格式:委托 formatValue 格式化绝对值并加符号", () => {
      const positive = formatDelta(42, "number", "USD");
      expect(positive.startsWith("+")).toBe(true);
    });
  });
});
