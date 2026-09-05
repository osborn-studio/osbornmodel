import { describe, expect, it } from "vitest";
import threeStatementFixture from "@/lib/finance-kernels/three-statement/fixture.json";
import { FinanceModelContractError, buildThreeStatementForecast, type ThreeStatementForecastInput } from "@/lib/finance-kernels/three-statement/upstream";
const threeStatementInput = threeStatementFixture as unknown as ThreeStatementForecastInput;

describe('buildThreeStatementForecast', () => {
  it('forecasts all statements from editable drivers and balances every period', () => {
    const result = buildThreeStatementForecast(threeStatementInput);

    expect(result.periods.map((period) => period.period)).toEqual(['FY2026E', 'FY2027E', 'FY2028E']);
    expect(result.periods[0].income_statement.revenue).toBeCloseTo(110);
    expect(result.periods.every((period) => Math.abs(period.checks.balance_sheet_difference) < 1e-9)).toBe(true);
    expect(result.model_status).toBe('OK');
  });

  it('rolls retained earnings and cash through net income, dividends, and cash flow', () => {
    const result = buildThreeStatementForecast(threeStatementInput);
    const first = result.periods[0];

    expect(first.balance_sheet.retained_earnings).toBeCloseTo(
      threeStatementInput.actual.retained_earnings + first.income_statement.net_income - first.cash_flow_statement.dividends,
    );
    expect(first.balance_sheet.cash).toBeCloseTo(
      threeStatementInput.actual.cash + first.cash_flow_statement.net_change_in_cash,
    );
    expect(first.checks.cash_roll_forward_difference).toBeCloseTo(0);
  });

  it('rejects unbalanced actuals, missing sources, or invalid forecast drivers', () => {
    expect(() => buildThreeStatementForecast({
      ...threeStatementInput,
      actual: { ...threeStatementInput.actual, cash: 21 },
    })).toThrow(FinanceModelContractError);
    expect(() => buildThreeStatementForecast({
      ...threeStatementInput,
      forecasts: [{ ...threeStatementInput.forecasts[0], source_document_ids: [] }],
    })).toThrow(/source_document_ids/);
    expect(() => buildThreeStatementForecast({
      ...threeStatementInput,
      forecasts: [{ ...threeStatementInput.forecasts[0], gross_margin: 1.2 }],
    })).toThrow(/gross_margin/);
  });

  it('keeps scenario output separate and never inserts a balance-sheet plug or trade action', () => {
    const result = buildThreeStatementForecast(threeStatementInput);

    expect(result).toMatchObject({ scenario: 'base', balance_sheet_plug: 'none', trade_action: 'none' });
    expect(result.periods.every((period) => !Object.keys(period.balance_sheet).some((key) => key.includes('plug')))).toBe(true);
  });
});

