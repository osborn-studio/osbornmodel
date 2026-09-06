import { describe, expect, it } from 'vitest';
import type { Position } from '@/lib/finance-kernels/portfolio-review/types';
import { diagnosePortfolio } from '@/lib/finance-kernels/portfolio-review/diagnosis';

const position = (overrides: Partial<Position & {user_id:string;realized_pnl:number;currency:string;opened_at:string}>) => ({
  user_id: 'user-1',
  ticker: '600519.SH',
  shares: 100,
  avg_cost: 100,
  realized_pnl: 0,
  currency: 'CNY',
  opened_at: '2026-01-01T00:00:00Z',
  closed_at: null,
  ...overrides,
});

describe('diagnosePortfolio', () => {
  it('computes weights, Top-1/Top-3 and HHI inside each currency bucket', () => {
    const result = diagnosePortfolio(
      [
        position({ ticker: '600519.SH', shares: 60 }),
        position({ ticker: '000001.SZ', shares: 40 }),
      ],
      { '600519.SH': 10, '000001.SZ': 10 },
    );

    expect(result.currencies.CNY.totalMarketValue).toBe(1000);
    expect(result.currencies.CNY.positions.map((item) => [item.ticker, item.weightPct])).toEqual([
      ['600519.SH', 60],
      ['000001.SZ', 40],
    ]);
    expect(result.currencies.CNY.top1WeightPct).toBe(60);
    expect(result.currencies.CNY.top3WeightPct).toBe(100);
    expect(result.currencies.CNY.hhi).toBeCloseTo(0.52, 8);
    expect(result.currencies.CNY.riskFlags).toContain('SINGLE_POSITION_CONCENTRATION');
    expect(result.currencies.CNY.riskFlags).toContain('HIGH_CONCENTRATION');
  });

  it('keeps CNY, USD and HKD independent instead of inventing an FX conversion', () => {
    const result = diagnosePortfolio(
      [
        position({ ticker: '600519.SH', shares: 10, currency: 'USD' }),
        position({ ticker: 'AAPL', shares: 5, currency: 'CNY' }),
        position({ ticker: '00700.HK', shares: 20, currency: 'CNY' }),
      ],
      { '600519.SH': 100, AAPL: 200, '00700.HK': 50 },
    );

    expect(result.currencies.CNY.totalMarketValue).toBe(1000);
    expect(result.currencies.USD.totalMarketValue).toBe(1000);
    expect(result.currencies.HKD.totalMarketValue).toBe(1000);
    expect(result.aggregateMarketValue).toBeNull();
    expect(result.aggregateMarketValueReason).toBe('fx_rates_required');
  });

  it('marks missing quotes incomplete and does not assign a fake zero weight', () => {
    const result = diagnosePortfolio(
      [position({ ticker: 'AAPL', shares: 5 }), position({ ticker: 'MSFT', shares: 10 })],
      { AAPL: 200 },
    );

    const usd = result.currencies.USD;
    expect(usd.complete).toBe(false);
    expect(usd.quotedPositions).toBe(1);
    expect(usd.openPositions).toBe(2);
    expect(usd.riskFlags).toContain('INCOMPLETE_QUOTES');
    expect(usd.positions.find((item) => item.ticker === 'MSFT')).toMatchObject({
      marketValue: null,
      weightPct: null,
      quoteStatus: 'missing',
    });
    expect(result.unresolvedTickers).toEqual(['MSFT']);
  });

  it('ignores closed positions and reports unsupported ticker identities explicitly', () => {
    const result = diagnosePortfolio(
      [
        position({ ticker: '600519.SH', closed_at: '2026-08-01T00:00:00Z' }),
        position({ ticker: '7203.T', shares: 10 }),
      ],
      { '600519.SH': 100, '7203.T': 50 },
    );

    expect(result.currencies.CNY.openPositions).toBe(0);
    expect(result.unsupportedTickers).toEqual(['7203.T']);
  });
});
