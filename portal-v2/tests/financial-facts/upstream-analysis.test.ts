import { describe, expect, it } from 'vitest';
import {
  ResearchAnalysisContractError,
  buildEarningsInterpretation,
  buildOperatingDriverReconciliation,
  type SourcedObservation,
} from '@/lib/finance-kernels/financial-facts/analysis-contract';

function observation(
  value: number | string,
  source: string,
  overrides: Partial<SourcedObservation> = {},
): SourcedObservation {
  return {
    value,
    unit: 'CNYm',
    period: '2026Q2',
    basis: 'GAAP-quarter',
    as_of: '2026-08-20',
    source_document_ids: [source],
    ...overrides,
  };
}

describe('buildEarningsInterpretation', () => {
  it('reconciles sourced statement metrics and preserves accounting basis', () => {
    const result = buildEarningsInterpretation({
      reporting_period: '2026Q2',
      metrics: [{
        key: 'revenue',
        label: 'Revenue',
        favorable_direction: 'higher',
        actual: observation(120, 'earnings-release'),
        estimate: observation(110, 'consensus'),
        prior: observation(100, 'prior-filing', { period: '2026Q1' }),
      }],
      cash_conversion: {
        operating_cash_flow: observation(90, 'cash-flow-statement'),
        net_income: observation(75, 'income-statement'),
      },
    });

    expect(result.metrics[0]).toMatchObject({
      key: 'revenue',
      surprise: 'beat',
      actual_vs_estimate: { status: 'compared', absolute_delta: 10 },
      actual_vs_prior: { status: 'compared', absolute_delta: 20 },
    });
    expect(result.accounting_bases).toEqual(['GAAP-quarter']);
    expect(result.cash_conversion).toEqual({ status: 'calculated', ratio: 1.2, reason: null });
  });

  it('retains sourced guidance and one-time items as separate evidence', () => {
    const result = buildEarningsInterpretation({
      reporting_period: '2026Q2',
      metrics: [{ key: 'revenue', label: 'Revenue', actual: observation(120, 'earnings-release') }],
      guidance: [{ text: 'Full-year revenue growth of 20%-25%.', source_document_ids: ['call-transcript'] }],
      one_time_items: [{ text: 'CNY 5m disposal gain.', source_document_ids: ['earnings-release'] }],
    });

    expect(result.guidance).toEqual([{ text: 'Full-year revenue growth of 20%-25%.', source_document_ids: ['call-transcript'] }]);
    expect(result.one_time_items).toEqual([{ text: 'CNY 5m disposal gain.', source_document_ids: ['earnings-release'] }]);
    expect(result.guidance).not.toBe(result.one_time_items);
  });

  it('refuses to compare GAAP actuals with non-GAAP estimates', () => {
    const result = buildEarningsInterpretation({
      reporting_period: '2026Q2',
      metrics: [{
        key: 'net_income',
        label: 'Net income',
        favorable_direction: 'higher',
        actual: observation(75, 'earnings-release'),
        estimate: observation(80, 'consensus', { basis: 'adjusted-quarter' }),
      }],
    });

    expect(result.metrics[0]).toMatchObject({
      surprise: null,
      actual_vs_estimate: { status: 'incomparable', reason: 'unit-or-basis-mismatch' },
    });
  });

  it('does not invent cash conversion when cash-flow inputs are missing', () => {
    const result = buildEarningsInterpretation({
      reporting_period: '2026Q2',
      metrics: [{ key: 'net_income', label: 'Net income', actual: observation(75, 'income-statement') }],
    });

    expect(result.cash_conversion).toEqual({ status: 'unavailable', ratio: null, reason: 'missing-inputs' });
  });
});

describe('buildOperatingDriverReconciliation', () => {
  it('reconciles sourced operating drivers to reported revenue within tolerance', () => {
    const result = buildOperatingDriverReconciliation({
      reporting_period: '2026Q2',
      reported_total: observation(120, 'income-statement'),
      expected_driver_keys: ['volume', 'price', 'mix'],
      drivers: [
        { key: 'volume', label: 'Volume', kind: 'volume', contribution: observation(70, 'operating-table') },
        { key: 'price', label: 'Price', kind: 'price', contribution: observation(30, 'operating-table') },
        { key: 'mix', label: 'Mix', kind: 'mix', contribution: observation(20, 'operating-table') },
      ],
      tolerance_ratio: 0.001,
    });

    expect(result).toMatchObject({
      reconciliation_status: 'reconciled',
      derived_total: 120,
      absolute_gap: 0,
      missing_driver_keys: [],
    });
  });

  it('separates management claims from analyst inferences', () => {
    const result = buildOperatingDriverReconciliation({
      reporting_period: '2026Q2',
      reported_total: observation(120, 'income-statement'),
      expected_driver_keys: ['volume'],
      drivers: [{ key: 'volume', label: 'Volume', kind: 'volume', contribution: observation(120, 'operating-table') }],
      management_claims: [{ text: 'Demand remained strong.', source_document_ids: ['call-transcript'] }],
      analyst_inferences: [{ text: 'Capacity may constrain the next quarter.', source_document_ids: ['capacity-filing'] }],
    });

    expect(result.management_claims[0].classification).toBe('management-claim');
    expect(result.analyst_inferences[0].classification).toBe('analyst-inference');
  });

  it('marks driver attribution unavailable when segment inputs are incomplete', () => {
    const result = buildOperatingDriverReconciliation({
      reporting_period: '2026Q2',
      reported_total: observation(120, 'income-statement'),
      expected_driver_keys: ['volume', 'price', 'mix'],
      drivers: [{ key: 'volume', label: 'Volume', kind: 'volume', contribution: observation(70, 'operating-table') }],
    });

    expect(result).toMatchObject({
      reconciliation_status: 'unavailable',
      derived_total: null,
      absolute_gap: null,
      missing_driver_keys: ['mix', 'price'],
    });
  });

  it('rejects mixed units or unsourced operating facts', () => {
    const base = {
      reporting_period: '2026Q2',
      reported_total: observation(120, 'income-statement'),
      expected_driver_keys: ['volume'],
    };
    expect(() => buildOperatingDriverReconciliation({
      ...base,
      drivers: [{ key: 'volume', label: 'Volume', kind: 'volume' as const, contribution: observation(0.07, 'operating-table', { unit: 'CNYbn' }) }],
    })).toThrow(ResearchAnalysisContractError);
    expect(() => buildOperatingDriverReconciliation({
      ...base,
      drivers: [{ key: 'volume', label: 'Volume', kind: 'volume' as const, contribution: observation(120, 'operating-table', { source_document_ids: [] }) }],
    })).toThrow(/source_document_ids/);
  });
});

