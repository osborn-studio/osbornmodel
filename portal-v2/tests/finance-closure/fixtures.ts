import { sampleInput as comps } from '@/lib/finance-kernels/trading-comps';
import { sampleInput as pager } from '@/lib/finance-kernels/company-onepager';
import { sampleInput as forecast } from '@/lib/finance-kernels/three-statement';
import { sampleInput as facts } from '@/lib/finance-kernels/financial-facts';
import { sampleInput as review } from '@/lib/finance-kernels/portfolio-review';
import { executeComps } from '@/lib/finance-kernels/trading-comps/runtime';
import { executeOnePager } from '@/lib/finance-kernels/company-onepager/runtime';
import { executeForecast } from '@/lib/finance-kernels/three-statement/runtime';
import { executeFacts } from '@/lib/finance-kernels/financial-facts/runtime';
import { executeReview } from '@/lib/finance-kernels/portfolio-review/runtime';
import { executeDemo } from '@/lib/finance-kernels/company-update/runtime';
import { memoryStore } from '../company-update/store-fixture';
export { memoryStore };
export const A = '11111111-1111-4111-8111-111111111111';
export const B = '22222222-2222-4222-8222-222222222222';
export const skills = [
 ['equity.trading-comps', 'FINANCE_TRADING_COMPS_ENABLED'],
 ['research.company-onepager', 'FINANCE_COMPANY_ONEPAGER_ENABLED'],
 ['finance.three-statement-forecast', 'FINANCE_THREE_STATEMENT_ENABLED'],
 ['finance.data-search', 'FINANCE_DATA_SEARCH_ENABLED'],
 ['finance.earnings-interpretation', 'FINANCE_EARNINGS_INTERPRETATION_ENABLED'],
 ['finance.operating-analysis', 'FINANCE_OPERATING_ANALYSIS_ENABLED'],
 ['equity.transaction-comps', 'FINANCE_TRANSACTION_COMPS_ENABLED'],
 ['finance.portfolio-diagnosis', 'FINANCE_PORTFOLIO_DIAGNOSIS_ENABLED'],
 ['finance.investment-review', 'FINANCE_INVESTMENT_REVIEW_ENABLED'],
 ['research.company-update', 'FINANCE_COMPANY_UPDATE_ENABLED'],
] as const;
export const commonFlags = ['RUN_PERSISTENCE_ENABLED', 'RUN_HISTORY_ENABLED', 'RUN_REPLAY_ENABLED', 'FINANCE_TRIAL_EVENTS_ENABLED'];
export async function makeRun(skill: typeof skills[number][0]) {
 const memory = memoryStore();
 const args = { userId: A, mode: 'sample' as const, idempotencyKey: 'closure-test', store: memory.store };
 const run = skill === 'equity.trading-comps' ? await executeComps({...args, input: comps})
 : skill === 'research.company-onepager' ? await executeOnePager({...args, input: pager})
 : skill === 'finance.three-statement-forecast' ? await executeForecast({...args, input: forecast})
 : skill === 'research.company-update' ? await executeDemo({...args, getOwn: async (_owner, id) => memory.details.get(id) ?? null})
 : skill === 'finance.data-search' || skill === 'finance.earnings-interpretation' || skill === 'finance.operating-analysis' ? await executeFacts({...args, skill, input: facts})
 : await executeReview({...args, skill, input: review});
 return { memory, id: run.id, record: memory.details.get(run.id)! };
}
