/**
 * Deterministic financial-model contracts.
 *
 * All calculations use caller-supplied, source-backed inputs. The engines do not
 * fetch data, invent missing values, use balance-sheet plugs, set target prices,
 * recommend securities, or place trades.
 */

export class FinanceModelContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FinanceModelContractError';
  }
}

export interface ThreeStatementActual {
  period: string;
  revenue: number;
  cogs: number;
  opex: number;
  depreciation: number;
  taxes: number;
  cash: number;
  accounts_receivable: number;
  inventory: number;
  net_ppe: number;
  accounts_payable: number;
  debt: number;
  share_capital: number;
  retained_earnings: number;
  source_document_ids: string[];
}

export interface ThreeStatementDriverSet {
  period: string;
  revenue_growth: number;
  gross_margin: number;
  opex_percent_revenue: number;
  tax_rate: number;
  dso: number;
  inventory_days: number;
  dpo: number;
  capex_percent_revenue: number;
  depreciation_percent_opening_ppe: number;
  dividend_payout: number;
  debt_change: number;
  source_document_ids: string[];
}

export interface ThreeStatementForecastInput {
  company: { name: string; ticker: string };
  currency: string;
  scenario?: 'bear' | 'base' | 'bull';
  actual: ThreeStatementActual;
  forecasts: ThreeStatementDriverSet[];
}

export interface ThreeStatementForecastPeriod {
  period: string;
  income_statement: {
    revenue: number;
    cogs: number;
    gross_profit: number;
    opex: number;
    depreciation: number;
    ebit: number;
    taxes: number;
    net_income: number;
  };
  balance_sheet: {
    cash: number;
    accounts_receivable: number;
    inventory: number;
    net_ppe: number;
    total_assets: number;
    accounts_payable: number;
    debt: number;
    share_capital: number;
    retained_earnings: number;
    total_liabilities_and_equity: number;
  };
  cash_flow_statement: {
    net_income: number;
    depreciation: number;
    change_in_accounts_receivable: number;
    change_in_inventory: number;
    change_in_accounts_payable: number;
    operating_cash_flow: number;
    capex: number;
    investing_cash_flow: number;
    debt_change: number;
    dividends: number;
    financing_cash_flow: number;
    net_change_in_cash: number;
  };
  checks: {
    balance_sheet_difference: number;
    cash_roll_forward_difference: number;
    retained_earnings_roll_forward_difference: number;
    status: 'OK' | 'ERROR';
  };
  source_document_ids: string[];
}

function requireText(value: string, field: string, maxLength = 300): void {
  if (typeof value !== 'string' || value.trim() === '') throw new FinanceModelContractError(`${field} is required`);
  if (value.length > maxLength) throw new FinanceModelContractError(`${field} exceeds ${maxLength} characters`);
}

function requireFinite(value: number, field: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new FinanceModelContractError(`${field} must be finite`);
}

function requireSourceIds(values: string[], field: string): void {
  if (!Array.isArray(values) || values.length === 0 || values.some((value) => typeof value !== 'string' || value.trim() === '')) {
    throw new FinanceModelContractError(`${field}.source_document_ids requires at least one source id`);
  }
}

function requireRatio(value: number, field: string): void {
  requireFinite(value, field);
  if (value < 0 || value > 1) throw new FinanceModelContractError(`${field} must be between 0 and 1`);
}

function round(value: number): number {
  return Math.round(value * 1e12) / 1e12;
}

export function buildThreeStatementForecast(input: ThreeStatementForecastInput): {
  company: ThreeStatementForecastInput['company'];
  currency: string;
  scenario: 'bear' | 'base' | 'bull';
  actual: ThreeStatementActual;
  periods: ThreeStatementForecastPeriod[];
  model_status: 'OK' | 'ERROR';
  balance_sheet_plug: 'none';
  trade_action: 'none';
  source_document_ids: string[];
} {
  requireText(input.company?.name, 'company.name', 160);
  requireText(input.company?.ticker, 'company.ticker', 30);
  requireText(input.currency, 'currency', 20);
  if (input.scenario && !['bear', 'base', 'bull'].includes(input.scenario)) {
    throw new FinanceModelContractError('scenario is invalid');
  }
  const actualNumericFields: Array<keyof Omit<ThreeStatementActual, 'period' | 'source_document_ids'>> = [
    'revenue', 'cogs', 'opex', 'depreciation', 'taxes', 'cash', 'accounts_receivable', 'inventory',
    'net_ppe', 'accounts_payable', 'debt', 'share_capital', 'retained_earnings',
  ];
  requireText(input.actual?.period, 'actual.period', 30);
  if (!input.actual.period.endsWith('A')) throw new FinanceModelContractError('actual.period must end in A');
  actualNumericFields.forEach((field) => requireFinite(input.actual[field], `actual.${field}`));
  requireSourceIds(input.actual.source_document_ids, 'actual');
  const historicalAssets = input.actual.cash + input.actual.accounts_receivable + input.actual.inventory + input.actual.net_ppe;
  const historicalLiabilitiesAndEquity = input.actual.accounts_payable + input.actual.debt + input.actual.share_capital + input.actual.retained_earnings;
  if (Math.abs(historicalAssets - historicalLiabilitiesAndEquity) > 1e-9) {
    throw new FinanceModelContractError('actual balance sheet must balance without a plug');
  }
  if (!Array.isArray(input.forecasts) || input.forecasts.length === 0) {
    throw new FinanceModelContractError('forecasts requires at least one period');
  }

  const seenPeriods = new Set<string>();
  for (const [index, driver] of input.forecasts.entries()) {
    requireText(driver.period, `forecasts[${index}].period`, 30);
    if (!driver.period.endsWith('E')) throw new FinanceModelContractError(`forecasts[${index}].period must end in E`);
    if (seenPeriods.has(driver.period)) throw new FinanceModelContractError(`forecasts contains duplicate period ${driver.period}`);
    seenPeriods.add(driver.period);
    requireFinite(driver.revenue_growth, `forecasts[${index}].revenue_growth`);
    if (driver.revenue_growth <= -1) throw new FinanceModelContractError(`forecasts[${index}].revenue_growth must be greater than -1`);
    requireRatio(driver.gross_margin, `forecasts[${index}].gross_margin`);
    requireRatio(driver.opex_percent_revenue, `forecasts[${index}].opex_percent_revenue`);
    requireRatio(driver.tax_rate, `forecasts[${index}].tax_rate`);
    requireRatio(driver.capex_percent_revenue, `forecasts[${index}].capex_percent_revenue`);
    requireRatio(driver.depreciation_percent_opening_ppe, `forecasts[${index}].depreciation_percent_opening_ppe`);
    requireRatio(driver.dividend_payout, `forecasts[${index}].dividend_payout`);
    for (const field of ['dso', 'inventory_days', 'dpo', 'debt_change'] as const) requireFinite(driver[field], `forecasts[${index}].${field}`);
    if (driver.dso < 0 || driver.inventory_days < 0 || driver.dpo < 0) {
      throw new FinanceModelContractError(`forecasts[${index}] working-capital days must be non-negative`);
    }
    requireSourceIds(driver.source_document_ids, `forecasts[${index}]`);
  }

  let priorRevenue = input.actual.revenue;
  let priorCash = input.actual.cash;
  let priorAccountsReceivable = input.actual.accounts_receivable;
  let priorInventory = input.actual.inventory;
  let priorNetPpe = input.actual.net_ppe;
  let priorAccountsPayable = input.actual.accounts_payable;
  let priorDebt = input.actual.debt;
  let priorRetainedEarnings = input.actual.retained_earnings;

  const periods = input.forecasts.map((driver): ThreeStatementForecastPeriod => {
    const revenue = priorRevenue * (1 + driver.revenue_growth);
    const cogs = revenue * (1 - driver.gross_margin);
    const grossProfit = revenue - cogs;
    const opex = revenue * driver.opex_percent_revenue;
    const depreciation = priorNetPpe * driver.depreciation_percent_opening_ppe;
    const ebit = grossProfit - opex - depreciation;
    const taxes = Math.max(0, ebit * driver.tax_rate);
    const netIncome = ebit - taxes;

    const accountsReceivable = revenue * driver.dso / 365;
    const inventory = cogs * driver.inventory_days / 365;
    const accountsPayable = cogs * driver.dpo / 365;
    const capex = revenue * driver.capex_percent_revenue;
    const netPpe = priorNetPpe + capex - depreciation;
    const debt = priorDebt + driver.debt_change;
    if (debt < 0) throw new FinanceModelContractError(`${driver.period} debt cannot be negative`);
    const dividends = Math.max(0, netIncome) * driver.dividend_payout;
    const retainedEarnings = priorRetainedEarnings + netIncome - dividends;

    const changeInAccountsReceivable = accountsReceivable - priorAccountsReceivable;
    const changeInInventory = inventory - priorInventory;
    const changeInAccountsPayable = accountsPayable - priorAccountsPayable;
    const operatingCashFlow = netIncome + depreciation - changeInAccountsReceivable - changeInInventory + changeInAccountsPayable;
    const investingCashFlow = -capex;
    const financingCashFlow = driver.debt_change - dividends;
    const netChangeInCash = operatingCashFlow + investingCashFlow + financingCashFlow;
    const cash = priorCash + netChangeInCash;
    const totalAssets = cash + accountsReceivable + inventory + netPpe;
    const totalLiabilitiesAndEquity = accountsPayable + debt + input.actual.share_capital + retainedEarnings;
    const balanceSheetDifference = round(totalAssets - totalLiabilitiesAndEquity);
    const cashRollForwardDifference = round(cash - (priorCash + netChangeInCash));
    const retainedEarningsRollForwardDifference = round(retainedEarnings - (priorRetainedEarnings + netIncome - dividends));
    const status = Math.max(
      Math.abs(balanceSheetDifference),
      Math.abs(cashRollForwardDifference),
      Math.abs(retainedEarningsRollForwardDifference),
    ) <= 1e-9 ? 'OK' as const : 'ERROR' as const;

    const period: ThreeStatementForecastPeriod = {
      period: driver.period,
      income_statement: {
        revenue, cogs, gross_profit: grossProfit, opex, depreciation, ebit, taxes, net_income: netIncome,
      },
      balance_sheet: {
        cash,
        accounts_receivable: accountsReceivable,
        inventory,
        net_ppe: netPpe,
        total_assets: totalAssets,
        accounts_payable: accountsPayable,
        debt,
        share_capital: input.actual.share_capital,
        retained_earnings: retainedEarnings,
        total_liabilities_and_equity: totalLiabilitiesAndEquity,
      },
      cash_flow_statement: {
        net_income: netIncome,
        depreciation,
        change_in_accounts_receivable: changeInAccountsReceivable,
        change_in_inventory: changeInInventory,
        change_in_accounts_payable: changeInAccountsPayable,
        operating_cash_flow: operatingCashFlow,
        capex,
        investing_cash_flow: investingCashFlow,
        debt_change: driver.debt_change,
        dividends,
        financing_cash_flow: financingCashFlow,
        net_change_in_cash: netChangeInCash,
      },
      checks: {
        balance_sheet_difference: balanceSheetDifference,
        cash_roll_forward_difference: cashRollForwardDifference,
        retained_earnings_roll_forward_difference: retainedEarningsRollForwardDifference,
        status,
      },
      source_document_ids: [...driver.source_document_ids],
    };

    priorRevenue = revenue;
    priorCash = cash;
    priorAccountsReceivable = accountsReceivable;
    priorInventory = inventory;
    priorNetPpe = netPpe;
    priorAccountsPayable = accountsPayable;
    priorDebt = debt;
    priorRetainedEarnings = retainedEarnings;
    return period;
  });

  return {
    company: input.company,
    currency: input.currency,
    scenario: input.scenario ?? 'base',
    actual: input.actual,
    periods,
    model_status: periods.every((period) => period.checks.status === 'OK') ? 'OK' : 'ERROR',
    balance_sheet_plug: 'none',
    trade_action: 'none',
    source_document_ids: [...new Set([
      ...input.actual.source_document_ids,
      ...input.forecasts.flatMap((forecast) => forecast.source_document_ids),
    ])].sort(),
  };
}

