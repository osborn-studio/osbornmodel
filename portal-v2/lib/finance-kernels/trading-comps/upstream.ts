// Extracted from stock-monitor fixed commit; see PROVENANCE.md and LICENSE.
export class FinanceModelContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FinanceModelContractError';
  }
}


export interface TradingPeerInput {
  ticker: string;
  name: string;
  comparable: boolean;
  comparability_reason: string;
  as_of: string;
  currency: string;
  ltm_period: string;
  ntm_period: string;
  share_price: number;
  diluted_shares: number;
  debt: number;
  cash: number;
  minority_interest: number;
  preferred_stock: number;
  revenue_ltm: number;
  ebitda_ltm: number;
  revenue_ntm: number;
  ebitda_ntm: number;
  source_document_ids: string[];
}

export interface TradingCompsInput {
  as_of: string;
  currency: string;
  period_basis: { ltm: string; ntm: string };
  peers: TradingPeerInput[];
}


interface DistributionStatistics {
  min: number;
  p25: number;
  median: number;
  p75: number;
  max: number;
}

function requireText(value: string, field: string, maxLength = 300): void {
  if (typeof value !== 'string' || value.trim() === '') throw new FinanceModelContractError(`${field} is required`);
  if (value.length > maxLength) throw new FinanceModelContractError(`${field} exceeds ${maxLength} characters`);
}

function requireFinite(value: number, field: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new FinanceModelContractError(`${field} must be finite`);
}

function requireDate(value: string | undefined, field: string): asserts value is string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw new FinanceModelContractError(`${field} must be a valid date`);
  }
}

function requireSourceIds(values: string[], field: string): void {
  if (!Array.isArray(values) || values.length === 0 || values.some((value) => typeof value !== 'string' || value.trim() === '')) {
    throw new FinanceModelContractError(`${field}.source_document_ids requires at least one source id`);
  }
}


function percentile(sortedValues: number[], percentileValue: number): number {
  const index = (sortedValues.length - 1) * percentileValue;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sortedValues[lower];
  return sortedValues[lower] + (sortedValues[upper] - sortedValues[lower]) * (index - lower);
}

function distribution(values: number[]): DistributionStatistics {
  const sorted = [...values].sort((left, right) => left - right);
  return {
    min: sorted[0],
    p25: percentile(sorted, 0.25),
    median: percentile(sorted, 0.5),
    p75: percentile(sorted, 0.75),
    max: sorted.at(-1) as number,
  };
}

export function buildTradingComps(input: TradingCompsInput): {
  as_of: string;
  currency: string;
  period_basis: TradingCompsInput['period_basis'];
  included_peers: Array<TradingPeerInput & {
    equity_value: number;
    enterprise_value: number;
    multiples: { ev_to_revenue_ltm: number; ev_to_ebitda_ltm: number; ev_to_revenue_ntm: number; ev_to_ebitda_ntm: number };
  }>;
  excluded_peers: Array<{ ticker: string; reason: string }>;
  statistics: Record<'ev_to_revenue_ltm' | 'ev_to_ebitda_ltm' | 'ev_to_revenue_ntm' | 'ev_to_ebitda_ntm', DistributionStatistics>;
  target_price_action: 'none';
  trade_action: 'none';
  source_document_ids: string[];
} {
  requireDate(input.as_of, 'as_of');
  requireText(input.currency, 'currency', 20);
  requireText(input.period_basis?.ltm, 'period_basis.ltm', 40);
  requireText(input.period_basis?.ntm, 'period_basis.ntm', 40);
  if (!Array.isArray(input.peers) || input.peers.length === 0) throw new FinanceModelContractError('peers requires at least one peer');
  const tickers = new Set<string>();
  const included: ReturnType<typeof buildTradingComps>['included_peers'] = [];
  const excluded: ReturnType<typeof buildTradingComps>['excluded_peers'] = [];
  const sources = new Set<string>();
  for (const [index, peer] of input.peers.entries()) {
    requireText(peer.ticker, `peers[${index}].ticker`, 30);
    requireText(peer.name, `peers[${index}].name`, 120);
    requireText(peer.comparability_reason, `peers[${index}].comparability_reason`, 300);
    if (tickers.has(peer.ticker)) throw new FinanceModelContractError(`peers contains duplicate ticker ${peer.ticker}`);
    tickers.add(peer.ticker);
    requireSourceIds(peer.source_document_ids, `peers[${index}]`);
    peer.source_document_ids.forEach((sourceId) => sources.add(sourceId));
    if (!peer.comparable) {
      excluded.push({ ticker: peer.ticker, reason: peer.comparability_reason });
      continue;
    }
    requireDate(peer.as_of, `peers[${index}].as_of`);
    if (peer.as_of !== input.as_of) throw new FinanceModelContractError(`peers[${index}].as_of must match as_of`);
    if (peer.currency !== input.currency) throw new FinanceModelContractError(`peers[${index}].currency must match currency`);
    if (peer.ltm_period !== input.period_basis.ltm || peer.ntm_period !== input.period_basis.ntm) {
      throw new FinanceModelContractError(`peers[${index}] LTM/NTM period basis must match`);
    }
    const fields: Array<keyof Pick<TradingPeerInput, 'share_price' | 'diluted_shares' | 'debt' | 'cash' | 'minority_interest' | 'preferred_stock' | 'revenue_ltm' | 'ebitda_ltm' | 'revenue_ntm' | 'ebitda_ntm'>> = [
      'share_price', 'diluted_shares', 'debt', 'cash', 'minority_interest', 'preferred_stock',
      'revenue_ltm', 'ebitda_ltm', 'revenue_ntm', 'ebitda_ntm',
    ];
    fields.forEach((field) => requireFinite(peer[field], `peers[${index}].${field}`));
    if (peer.share_price < 0 || peer.diluted_shares <= 0 || peer.revenue_ltm <= 0 || peer.ebitda_ltm <= 0 || peer.revenue_ntm <= 0 || peer.ebitda_ntm <= 0) {
      throw new FinanceModelContractError(`peers[${index}] comparable market and financial inputs must be positive`);
    }
    const equityValue = peer.share_price * peer.diluted_shares;
    const enterpriseValue = equityValue + peer.debt + peer.minority_interest + peer.preferred_stock - peer.cash;
    included.push({
      ...peer,
      equity_value: equityValue,
      enterprise_value: enterpriseValue,
      multiples: {
        ev_to_revenue_ltm: enterpriseValue / peer.revenue_ltm,
        ev_to_ebitda_ltm: enterpriseValue / peer.ebitda_ltm,
        ev_to_revenue_ntm: enterpriseValue / peer.revenue_ntm,
        ev_to_ebitda_ntm: enterpriseValue / peer.ebitda_ntm,
      },
    });
  }
  if (included.length === 0) throw new FinanceModelContractError('at least one comparable peer is required');

  return {
    as_of: input.as_of,
    currency: input.currency,
    period_basis: input.period_basis,
    included_peers: included,
    excluded_peers: excluded,
    statistics: {
      ev_to_revenue_ltm: distribution(included.map((peer) => peer.multiples.ev_to_revenue_ltm)),
      ev_to_ebitda_ltm: distribution(included.map((peer) => peer.multiples.ev_to_ebitda_ltm)),
      ev_to_revenue_ntm: distribution(included.map((peer) => peer.multiples.ev_to_revenue_ntm)),
      ev_to_ebitda_ntm: distribution(included.map((peer) => peer.multiples.ev_to_ebitda_ntm)),
    },
    target_price_action: 'none',
    trade_action: 'none',
    source_document_ids: [...sources].sort(),
  };
}

