import { describe, expect, it } from 'vitest';
import {
  buildEarningsCommentaryBridge,
  type SourcedObservation,
} from '@/lib/finance-kernels/financial-facts/update-contract';

function observation(
  value: number | string,
  source: string,
  overrides: Partial<SourcedObservation> = {},
): SourcedObservation {
  return {
    value,
    unit: 'CNYm',
    period: '2026Q2',
    basis: 'reported-quarter',
    as_of: '2026-08-20',
    source_document_ids: [source],
    ...overrides,
  };
}

describe('buildEarningsCommentaryBridge', () => {
  it('computes actual versus estimate and prior only from comparable sourced values', () => {
    const result = buildEarningsCommentaryBridge({
      reporting_period: '2026Q2',
      metrics: [{
        key: 'revenue',
        label: 'Revenue',
        favorable_direction: 'higher',
        actual: observation(120, 'earnings-release'),
        estimate: observation(110, 'consensus'),
        prior: observation(100, 'prior-filing', { period: '2026Q1' }),
      }],
      one_time_items: [{ text: 'Asset disposal gain of CNY 5m', source_document_ids: ['earnings-release'] }],
    });

    expect(result.metrics[0]).toMatchObject({
      surprise: 'beat',
      actual_vs_estimate: { status: 'compared', absolute_delta: 10, pct_delta: 10 / 110 },
      actual_vs_prior: { status: 'compared', absolute_delta: 20, pct_delta: 0.2 },
    });
    expect(result.one_time_items).toEqual([
      { text: 'Asset disposal gain of CNY 5m', source_document_ids: ['earnings-release'] },
    ]);
    expect(result.thesis_action).toBe('human-review-required');
  });

  it('respects lower-is-favorable metrics when classifying surprise', () => {
    const result = buildEarningsCommentaryBridge({
      reporting_period: '2026Q2',
      metrics: [{
        key: 'opex',
        label: 'Operating expense',
        favorable_direction: 'lower',
        actual: observation(35, 'earnings-release'),
        estimate: observation(40, 'consensus'),
      }],
    });
    expect(result.metrics[0].surprise).toBe('beat');
  });

  it('does not invent beat or miss when consensus is absent', () => {
    const result = buildEarningsCommentaryBridge({
      reporting_period: '2026Q2',
      metrics: [{
        key: 'revenue',
        label: 'Revenue',
        favorable_direction: 'higher',
        actual: observation(120, 'earnings-release'),
        prior: observation(100, 'prior-filing', { period: '2026Q1' }),
      }],
    });
    expect(result.metrics[0]).toMatchObject({
      surprise: null,
      actual_vs_estimate: { status: 'missing-benchmark', absolute_delta: null, pct_delta: null },
    });
  });

  it('marks mismatched estimate periods incomparable instead of forcing beat or miss', () => {
    const result = buildEarningsCommentaryBridge({
      reporting_period: '2026Q2',
      metrics: [{
        key: 'revenue',
        label: 'Revenue',
        favorable_direction: 'higher',
        actual: observation(120, 'earnings-release'),
        estimate: observation(110, 'consensus', { period: '2026Q1' }),
      }],
    });
    expect(result.metrics[0]).toMatchObject({
      surprise: null,
      actual_vs_estimate: { status: 'incomparable', reason: 'period-mismatch' },
    });
  });
});

