import type { Position } from './types';
export type PortfolioCurrency = 'CNY' | 'USD' | 'HKD';
export interface Pnl { value: number; pct: number }

export function unrealizedPnl(p: Position, price: number | null | undefined): Pnl | null {
  if (!price || p.shares <= 0 || p.closed_at) return null;
  const value = (price - p.avg_cost) * p.shares;
  const pct = p.avg_cost > 0 ? ((price - p.avg_cost) / p.avg_cost) * 100 : 0;
  return { value, pct };
}

