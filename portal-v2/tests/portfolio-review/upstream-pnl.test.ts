import { describe, it, expect } from 'vitest';
import { unrealizedPnl } from '@/lib/finance-kernels/portfolio-review/pnl';
import type { Position } from '@/lib/finance-kernels/portfolio-review/types';

const pos = (o: Partial<Position>) => ({
  user_id: 'u', ticker: '300750', shares: 100, avg_cost: 400,
  realized_pnl: 0, currency: 'CNY', opened_at: '2026-01-01', closed_at: null, ...o,
});

describe('unrealizedPnl', () => {
  it('computes value and pct from live price', () => {
    const r = unrealizedPnl(pos({}), 480);
    expect(r).toEqual({ value: 8000, pct: 20 });
  });
  it('returns null without a price or for closed positions', () => {
    expect(unrealizedPnl(pos({}), null)).toBeNull();
    expect(unrealizedPnl(pos({ shares: 0, closed_at: '2026-02-01' }), 480)).toBeNull();
  });
});

