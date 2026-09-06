import type { Position } from './types';
import { classifyMarket } from './types';
import { unrealizedPnl, type PortfolioCurrency } from './pnl';

export type PortfolioRiskFlag =
  | 'INCOMPLETE_QUOTES'
  | 'SINGLE_POSITION_CONCENTRATION'
  | 'HIGH_CONCENTRATION';

export interface DiagnosedPosition {
  ticker: string;
  currency: PortfolioCurrency;
  shares: number;
  avgCost: number;
  price: number | null;
  marketValue: number | null;
  weightPct: number | null;
  unrealizedPnl: number | null;
  unrealizedPct: number | null;
  quoteStatus: 'complete' | 'missing';
}

export interface PortfolioCurrencyDiagnosis {
  currency: PortfolioCurrency;
  totalMarketValue: number;
  openPositions: number;
  quotedPositions: number;
  complete: boolean;
  top1WeightPct: number;
  top3WeightPct: number;
  hhi: number;
  positions: DiagnosedPosition[];
  riskFlags: PortfolioRiskFlag[];
}

export interface PortfolioDiagnosis {
  currencies: Record<PortfolioCurrency, PortfolioCurrencyDiagnosis>;
  unresolvedTickers: string[];
  unsupportedTickers: string[];
  aggregateMarketValue: null;
  aggregateMarketValueReason: 'fx_rates_required';
}

function currencyForTicker(ticker: string): PortfolioCurrency | null {
  const market = classifyMarket(ticker);
  if (market === 'A') return 'CNY';
  if (market === 'US') return 'USD';
  if (market === 'HK') return 'HKD';
  return null;
}

function emptyBucket(currency: PortfolioCurrency): PortfolioCurrencyDiagnosis {
  return {
    currency,
    totalMarketValue: 0,
    openPositions: 0,
    quotedPositions: 0,
    complete: true,
    top1WeightPct: 0,
    top3WeightPct: 0,
    hhi: 0,
    positions: [],
    riskFlags: [],
  };
}

function round(value: number, digits = 8): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function diagnosePortfolio(
  positions: Position[],
  prices: Record<string, number | null | undefined>,
): PortfolioDiagnosis {
  const currencies: Record<PortfolioCurrency, PortfolioCurrencyDiagnosis> = {
    CNY: emptyBucket('CNY'),
    USD: emptyBucket('USD'),
    HKD: emptyBucket('HKD'),
  };
  const unresolvedTickers: string[] = [];
  const unsupportedTickers: string[] = [];

  for (const position of positions) {
    if (position.shares <= 0 || position.closed_at) continue;
    const currency = currencyForTicker(position.ticker);
    if (!currency) {
      unsupportedTickers.push(position.ticker);
      continue;
    }

    const bucket = currencies[currency];
    bucket.openPositions += 1;
    const rawPrice = prices[position.ticker];
    const price = typeof rawPrice === 'number' && Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : null;
    const pnl = unrealizedPnl(position, price);
    if (price === null) unresolvedTickers.push(position.ticker);
    else bucket.quotedPositions += 1;

    bucket.positions.push({
      ticker: position.ticker,
      currency,
      shares: position.shares,
      avgCost: position.avg_cost,
      price,
      marketValue: price === null ? null : price * position.shares,
      weightPct: null,
      unrealizedPnl: pnl?.value ?? null,
      unrealizedPct: pnl?.pct ?? null,
      quoteStatus: price === null ? 'missing' : 'complete',
    });
  }

  for (const bucket of Object.values(currencies)) {
    bucket.positions.sort((left, right) => {
      if (left.marketValue === null) return right.marketValue === null ? left.ticker.localeCompare(right.ticker) : 1;
      if (right.marketValue === null) return -1;
      return right.marketValue - left.marketValue || left.ticker.localeCompare(right.ticker);
    });
    bucket.totalMarketValue = bucket.positions.reduce((sum, item) => sum + (item.marketValue ?? 0), 0);
    for (const item of bucket.positions) {
      if (item.marketValue !== null && bucket.totalMarketValue > 0) {
        item.weightPct = round((item.marketValue / bucket.totalMarketValue) * 100);
      }
    }

    const weights = bucket.positions
      .map((item) => item.weightPct)
      .filter((weight): weight is number => weight !== null);
    bucket.top1WeightPct = weights[0] ?? 0;
    bucket.top3WeightPct = round(weights.slice(0, 3).reduce((sum, weight) => sum + weight, 0));
    bucket.hhi = round(weights.reduce((sum, weight) => sum + (weight / 100) ** 2, 0));
    bucket.complete = bucket.quotedPositions === bucket.openPositions;
    if (!bucket.complete) bucket.riskFlags.push('INCOMPLETE_QUOTES');
    if (bucket.top1WeightPct >= 50) bucket.riskFlags.push('SINGLE_POSITION_CONCENTRATION');
    if (bucket.hhi >= 0.25) bucket.riskFlags.push('HIGH_CONCENTRATION');
  }

  return {
    currencies,
    unresolvedTickers: [...new Set(unresolvedTickers)].sort(),
    unsupportedTickers: [...new Set(unsupportedTickers)].sort(),
    aggregateMarketValue: null,
    aggregateMarketValueReason: 'fx_rates_required',
  };
}
