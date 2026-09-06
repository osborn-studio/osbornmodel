export class FinanceModelContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FinanceModelContractError';
  }
}

export interface TransactionDealInput {
  deal_id: string;
  target_name: string;
  classification: 'comparable' | 'incomplete' | 'ambiguous';
  exclusion_reason: string | null;
  announcement_date?: string;
  signing_date?: string;
  closing_date?: string;
  currency: string;
  control_acquired_percent?: number;
  equity_consideration?: number;
  assumed_debt?: number;
  cash_acquired?: number;
  target_revenue_ltm?: number;
  target_ebitda_ltm?: number;
  unaffected_share_price?: number;
  offer_share_price?: number;
  official_source_document_ids: string[];
}

export interface TransactionCompsInput {
  currency: string;
  deals: TransactionDealInput[];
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

function requireComparableDealNumber(deal: TransactionDealInput, field: keyof Pick<TransactionDealInput,
  'control_acquired_percent' | 'equity_consideration' | 'assumed_debt' | 'cash_acquired' | 'target_revenue_ltm' | 'target_ebitda_ltm' | 'unaffected_share_price' | 'offer_share_price'
>, index: number): number {
  const value = deal[field];
  requireFinite(value as number, `deals[${index}].${field}`);
  return value as number;
}

export function buildTransactionComps(input: TransactionCompsInput): {
  currency: string;
  included_deals: Array<TransactionDealInput & {
    announcement_date: string;
    signing_date: string;
    closing_date: string;
    control_acquired_percent: number;
    enterprise_value: number;
    multiples: { ev_to_revenue_ltm: number; ev_to_ebitda_ltm: number };
    unaffected_premium: number;
  }>;
  excluded_deals: Array<{ deal_id: string; classification: 'incomplete' | 'ambiguous'; reason: string }>;
  statistics: { ev_to_revenue_ltm: DistributionStatistics; ev_to_ebitda_ltm: DistributionStatistics; unaffected_premium: DistributionStatistics };
  valuation_action: 'human-review-required';
  trade_action: 'none';
  source_document_ids: string[];
} {
  requireText(input.currency, 'currency', 20);
  if (!Array.isArray(input.deals) || input.deals.length === 0) throw new FinanceModelContractError('deals requires at least one deal');
  const ids = new Set<string>();
  const included: ReturnType<typeof buildTransactionComps>['included_deals'] = [];
  const excluded: ReturnType<typeof buildTransactionComps>['excluded_deals'] = [];
  const sources = new Set<string>();
  for (const [index, deal] of input.deals.entries()) {
    requireText(deal.deal_id, `deals[${index}].deal_id`, 80);
    requireText(deal.target_name, `deals[${index}].target_name`, 160);
    if (ids.has(deal.deal_id)) throw new FinanceModelContractError(`deals contains duplicate deal_id ${deal.deal_id}`);
    ids.add(deal.deal_id);
    if (
      !Array.isArray(deal.official_source_document_ids)
      || deal.official_source_document_ids.length === 0
      || deal.official_source_document_ids.some((value) => typeof value !== 'string' || value.trim() === '')
    ) {
      throw new FinanceModelContractError(`deals[${index}].official_source_document_ids requires at least one source id`);
    }
    deal.official_source_document_ids.forEach((sourceId) => sources.add(sourceId));
    if (deal.currency !== input.currency) throw new FinanceModelContractError(`deals[${index}].currency must match currency`);
    if (deal.classification !== 'comparable') {
      if (deal.classification !== 'incomplete' && deal.classification !== 'ambiguous') {
        throw new FinanceModelContractError(`deals[${index}].classification is invalid`);
      }
      requireText(deal.exclusion_reason ?? '', `deals[${index}].exclusion_reason`, 300);
      excluded.push({ deal_id: deal.deal_id, classification: deal.classification, reason: deal.exclusion_reason as string });
      continue;
    }
    if (deal.exclusion_reason !== null) throw new FinanceModelContractError(`deals[${index}].exclusion_reason must be null for comparable deals`);
    requireDate(deal.announcement_date, `deals[${index}].announcement_date`);
    requireDate(deal.signing_date, `deals[${index}].signing_date`);
    requireDate(deal.closing_date, `deals[${index}].closing_date`);
    if (Date.parse(deal.announcement_date) > Date.parse(deal.signing_date) || Date.parse(deal.signing_date) > Date.parse(deal.closing_date)) {
      throw new FinanceModelContractError(`deals[${index}] dates must be ordered announcement, signing, closing`);
    }
    const controlAcquiredPercent = requireComparableDealNumber(deal, 'control_acquired_percent', index);
    if (controlAcquiredPercent <= 50 || controlAcquiredPercent > 100) {
      throw new FinanceModelContractError(`deals[${index}].control_acquired_percent must represent control within (50, 100]`);
    }
    const equityConsideration = requireComparableDealNumber(deal, 'equity_consideration', index);
    const assumedDebt = requireComparableDealNumber(deal, 'assumed_debt', index);
    const cashAcquired = requireComparableDealNumber(deal, 'cash_acquired', index);
    const targetRevenueLtm = requireComparableDealNumber(deal, 'target_revenue_ltm', index);
    const targetEbitdaLtm = requireComparableDealNumber(deal, 'target_ebitda_ltm', index);
    const unaffectedSharePrice = requireComparableDealNumber(deal, 'unaffected_share_price', index);
    const offerSharePrice = requireComparableDealNumber(deal, 'offer_share_price', index);
    if (equityConsideration <= 0 || targetRevenueLtm <= 0 || targetEbitdaLtm <= 0 || unaffectedSharePrice <= 0 || offerSharePrice <= 0) {
      throw new FinanceModelContractError(`deals[${index}] comparable transaction values must be positive`);
    }
    const enterpriseValue = equityConsideration + assumedDebt - cashAcquired;
    included.push({
      ...deal,
      announcement_date: deal.announcement_date,
      signing_date: deal.signing_date,
      closing_date: deal.closing_date,
      control_acquired_percent: controlAcquiredPercent,
      enterprise_value: enterpriseValue,
      multiples: {
        ev_to_revenue_ltm: enterpriseValue / targetRevenueLtm,
        ev_to_ebitda_ltm: enterpriseValue / targetEbitdaLtm,
      },
      unaffected_premium: offerSharePrice / unaffectedSharePrice - 1,
    });
  }
  if (included.length === 0) throw new FinanceModelContractError('at least one comparable transaction is required');

  return {
    currency: input.currency,
    included_deals: included,
    excluded_deals: excluded,
    statistics: {
      ev_to_revenue_ltm: distribution(included.map((deal) => deal.multiples.ev_to_revenue_ltm)),
      ev_to_ebitda_ltm: distribution(included.map((deal) => deal.multiples.ev_to_ebitda_ltm)),
      unaffected_premium: distribution(included.map((deal) => deal.unaffected_premium)),
    },
    valuation_action: 'human-review-required',
    trade_action: 'none',
    source_document_ids: [...sources].sort(),
  };
}
