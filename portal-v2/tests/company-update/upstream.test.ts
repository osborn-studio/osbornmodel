import { describe, expect, it } from 'vitest';
import {
  ResearchUpdateContractError,
  buildCompanyUpdateDelta,
  type SourcedObservation,
} from '@/lib/finance-kernels/company-update/upstream';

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

describe('buildCompanyUpdateDelta', () => {
  it('preserves both version ids and source lineage for changed and added metrics', () => {
    const result = buildCompanyUpdateDelta({
      previous: {
        version_id: 'report-v1',
        as_of: '2026-05-01',
        metrics: [
          { key: 'revenue', label: 'Revenue', observation: observation(100, 'filing-v1', { period: '2026Q1' }) },
        ],
      },
      current: {
        version_id: 'report-v2',
        as_of: '2026-08-20',
        metrics: [
          { key: 'revenue', label: 'Revenue', observation: observation(120, 'filing-v2') },
          { key: 'gross_margin', label: 'Gross margin', observation: observation(42, 'filing-v2', { unit: '%' }) },
        ],
      },
    });

    expect(result.lineage).toEqual({ previous_version_id: 'report-v1', current_version_id: 'report-v2' });
    expect(result.changes).toHaveLength(2);
    expect(result.changes[0]).toMatchObject({
      key: 'gross_margin',
      status: 'added',
      previous: null,
      current: { source_document_ids: ['filing-v2'] },
    });
    expect(result.changes[1]).toMatchObject({
      key: 'revenue',
      status: 'changed',
      absolute_delta: 20,
      pct_delta: 0.2,
      previous: { period: '2026Q1', source_document_ids: ['filing-v1'] },
      current: { period: '2026Q2', source_document_ids: ['filing-v2'] },
    });
    expect(result.thesis_action).toBe('human-review-required');
    expect(result.monitor_action).toBe('human-confirmation-required');
  });

  it('reports removed metrics without erasing their prior evidence', () => {
    const result = buildCompanyUpdateDelta({
      previous: {
        version_id: 'report-v1',
        as_of: '2026-05-01',
        metrics: [{ key: 'backlog', label: 'Backlog', observation: observation(80, 'filing-v1') }],
      },
      current: { version_id: 'report-v2', as_of: '2026-08-20', metrics: [] },
    });

    expect(result.changes).toEqual([
      expect.objectContaining({
        key: 'backlog',
        status: 'removed',
        previous: expect.objectContaining({ source_document_ids: ['filing-v1'] }),
        current: null,
      }),
    ]);
  });

  it('marks unit or accounting-basis changes incomparable instead of fabricating a delta', () => {
    const result = buildCompanyUpdateDelta({
      previous: {
        version_id: 'report-v1',
        as_of: '2026-05-01',
        metrics: [{ key: 'revenue', label: 'Revenue', observation: observation(100, 'filing-v1') }],
      },
      current: {
        version_id: 'report-v2',
        as_of: '2026-08-20',
        metrics: [{
          key: 'revenue',
          label: 'Revenue',
          observation: observation(0.12, 'filing-v2', { unit: 'CNYbn', basis: 'adjusted-quarter' }),
        }],
      },
    });

    expect(result.changes[0]).toMatchObject({
      status: 'incomparable',
      absolute_delta: null,
      pct_delta: null,
      reason: 'unit-or-basis-mismatch',
    });
  });

  it('rejects duplicate or unsourced facts instead of silently overwriting them', () => {
    const base = {
      version_id: 'report-v1',
      as_of: '2026-05-01',
      metrics: [{ key: 'revenue', label: 'Revenue', observation: observation(100, 'filing-v1') }],
    };
    expect(() => buildCompanyUpdateDelta({
      previous: base,
      current: {
        version_id: 'report-v2',
        as_of: '2026-08-20',
        metrics: [
          { key: 'revenue', label: 'Revenue', observation: observation(120, 'filing-v2') },
          { key: 'revenue', label: 'Revenue duplicate', observation: observation(121, 'filing-v2') },
        ],
      },
    })).toThrow(ResearchUpdateContractError);
    expect(() => buildCompanyUpdateDelta({
      previous: base,
      current: {
        version_id: 'report-v2',
        as_of: '2026-08-20',
        metrics: [{
          key: 'revenue',
          label: 'Revenue',
          observation: observation(120, 'filing-v2', { source_document_ids: [] }),
        }],
      },
    })).toThrow(/source_document_ids/);
  });
});

