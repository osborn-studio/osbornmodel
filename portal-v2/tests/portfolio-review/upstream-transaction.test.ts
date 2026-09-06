import {describe,it,expect} from 'vitest';
import {buildTransactionComps,type TransactionCompsInput} from '@/lib/finance-kernels/portfolio-review/transaction';
import transactionCompsFixture from '@/lib/finance-kernels/portfolio-review/transaction-comps-demo.json';
const transactionCompsInput = transactionCompsFixture as unknown as TransactionCompsInput;

describe('buildTransactionComps', () => {
  it('calculates enterprise value, transaction multiples, and unaffected premium', () => {
    const result = buildTransactionComps(transactionCompsInput);

    expect(result.included_deals[0]).toMatchObject({ deal_id: 'deal-a', enterprise_value: 530 });
    expect(result.included_deals[0].multiples.ev_to_ebitda_ltm).toBeCloseTo(13.25);
    expect(result.included_deals[0].unaffected_premium).toBeCloseTo(0.25);
  });

  it('retains announcement, signing, close, consideration, control, and official terms', () => {
    const result = buildTransactionComps(transactionCompsInput);

    expect(result.included_deals[1]).toMatchObject({
      announcement_date: '2025-03-01',
      signing_date: '2025-03-02',
      closing_date: '2025-07-15',
      control_acquired_percent: 80,
      official_source_document_ids: ['deal-b-agreement', 'deal-b-announcement'],
    });
  });

  it('excludes incomplete or ambiguous deals with explicit reasons', () => {
    const result = buildTransactionComps(transactionCompsInput);

    expect(result.excluded_deals).toEqual([
      { deal_id: 'deal-x', classification: 'ambiguous', reason: 'Consideration structure was not disclosed clearly.' },
      { deal_id: 'deal-y', classification: 'incomplete', reason: 'Closing and control terms were not available in the official fixture.' },
    ]);
    expect(result.included_deals.map((deal) => deal.deal_id)).toEqual(['deal-a', 'deal-b', 'deal-c']);
  });

  it('rejects a comparable deal without official sources, dates, or control and never trades', () => {
    const baseDeal = transactionCompsInput.deals[0];
    expect(() => buildTransactionComps({
      ...transactionCompsInput,
      deals: [{ ...baseDeal, official_source_document_ids: [] }],
    })).toThrow(/official_source_document_ids/);
    expect(() => buildTransactionComps({
      ...transactionCompsInput,
      deals: [{ ...baseDeal, closing_date: undefined }],
    })).toThrow(/closing_date/);
    expect(() => buildTransactionComps({
      ...transactionCompsInput,
      deals: [{ ...baseDeal, control_acquired_percent: 0 }],
    })).toThrow(/control_acquired_percent/);
    const result = buildTransactionComps(transactionCompsInput);
    expect(result).toMatchObject({ valuation_action: 'human-review-required', trade_action: 'none' });
  });
});
