import { describe, expect, it } from 'vitest';
import companyFixture from '@/lib/finance-kernels/company-onepager/fixture.json';
import {
  OnePagerContractError,
  buildCompanyOnePager,
  type SourcedObservation,
} from '@/lib/finance-kernels/company-onepager/upstream';

function observation(
  value: number | string,
  source: string,
  overrides: Partial<SourcedObservation> = {},
): SourcedObservation {
  return {
    value,
    unit: 'CNYm',
    period: 'FY2026E',
    basis: 'synthetic-fixture',
    as_of: '2026-09-01',
    source_document_ids: [source],
    ...overrides,
  };
}

const note = (text: string, source = 'source-1') => ({ text, source_document_ids: [source] });

describe('buildCompanyOnePager', () => {
  const base = companyFixture;

  it('builds a source-backed company brief with a one-page content budget', () => {
    const result = buildCompanyOnePager(base);

    expect(result).toMatchObject({
      kind: 'company-onepager',
      company: { name: 'Demo Photon Systems', ticker: 'DEMO' },
      page_limit: 1,
      document_status: 'draft',
      valuation_status: 'available',
      trade_action: 'none',
    });
    expect(result.source_document_ids).toEqual([
      'company-profile', 'dcf-fixture', 'event-fixture', 'financial-fixture', 'risk-fixture',
    ]);
  });

  it('keeps valuation unavailable and exposes the data gap instead of filling the page', () => {
    const result = buildCompanyOnePager({
      ...base,
      valuation: [],
      data_gaps: ['No comparable or DCF input was supplied.'],
    });

    expect(result.valuation_status).toBe('unavailable');
    expect(result.valuation).toEqual([]);
    expect(result.data_gaps).toEqual(['No comparable or DCF input was supplied.']);
  });

  it('rejects an unsourced company metric instead of printing an orphan number', () => {
    expect(() => buildCompanyOnePager({
      ...base,
      key_metrics: [{ label: 'Revenue', observation: observation(120, 'financial-fixture', { source_document_ids: [] }) }],
    })).toThrow(/source_document_ids/);
  });

  it('rejects content that exceeds the single-page budget', () => {
    expect(() => buildCompanyOnePager({
      ...base,
      catalysts: [
        note('Catalyst one.'), note('Catalyst two.'), note('Catalyst three.'), note('Catalyst four.'),
      ],
    })).toThrow(OnePagerContractError);
  });
});

