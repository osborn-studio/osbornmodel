import type { FinanceResearchConfig } from '../config';
import type { CloudResearchProvider } from '../finance-lab-v2/engine';
import { createFinanceJsonProvider } from './finance-json';

export interface FinanceResearchPair { primary: CloudResearchProvider; verifier: CloudResearchProvider }

/** No network call during construction; absent configuration remains disabled. */
export function buildFinanceResearchPair(config: FinanceResearchConfig | undefined): FinanceResearchPair | undefined {
  if (config === undefined) return undefined;
  if (config.pair === 'deepseek4-qwen38') return {
    primary: createFinanceJsonProvider('deepseek', config.deepseekApiKey),
    verifier: createFinanceJsonProvider('qwen', config.qwenApiKey),
  };
  if (config.pair !== 'qwen38-deepseek4') throw new Error('FINANCE_RESEARCH_CONFIGURATION_INVALID');
  return {
    primary: createFinanceJsonProvider('qwen', config.qwenApiKey),
    verifier: createFinanceJsonProvider('deepseek', config.deepseekApiKey),
  };
}
