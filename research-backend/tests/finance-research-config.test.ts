import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config';
import { buildFinanceResearchPair } from '../src/providers/finance-research-pair';
import { createFinanceJsonProvider } from '../src/providers/finance-json';

vi.mock('../src/providers/finance-json', () => ({ createFinanceJsonProvider: vi.fn((profile: string) => ({ name: `finance-json-${profile}`, generate: vi.fn() })) }));
const official = {
  BACKEND_API_KEY: 'test-backend', SEARCH_PROVIDER: 'mock',
  PRIMARY_PROVIDER: 'openai-compat', PRIMARY_BASE_URL: 'https://api.deepseek.com', PRIMARY_API_KEY: 'test-ds-key', PRIMARY_MODEL: 'legacy-ds',
  VERIFIER_PROVIDER: 'openai-compat', VERIFIER_BASE_URL: 'https://dashscope.aliyuncs.com/compatible-mode/v1', VERIFIER_API_KEY: 'test-qwen-key', VERIFIER_MODEL: 'legacy-qwen',
};
describe('finance-only model pair configuration', () => {
  it('is absent by default and creates no new provider', () => {
    vi.mocked(createFinanceJsonProvider).mockClear();
    const config = loadConfig({ BACKEND_API_KEY: 'test' });
    expect(config.financeResearch).toBeUndefined();
    expect(buildFinanceResearchPair(config.financeResearch)).toBeUndefined();
    expect(createFinanceJsonProvider).not.toHaveBeenCalled();
  });
  it('reuses only the matching official credentials, reverses finance roles, and leaves legacy unchanged', () => {
    vi.mocked(createFinanceJsonProvider).mockClear();
    const before = loadConfig(official);
    const config = loadConfig({ ...official, FINANCE_RESEARCH_MODEL_PAIR: 'qwen38-deepseek4' });
    expect(config.primary).toEqual(before.primary); expect(config.verifier).toEqual(before.verifier);
    expect(config.financeResearch).toEqual({ pair: 'qwen38-deepseek4', qwenApiKey: 'test-qwen-key', deepseekApiKey: 'test-ds-key' });
    const pair = buildFinanceResearchPair(config.financeResearch)!;
    expect(pair.primary.name).toBe('finance-json-qwen'); expect(pair.verifier.name).toBe('finance-json-deepseek');
    expect(createFinanceJsonProvider).toHaveBeenNthCalledWith(1, 'qwen', 'test-qwen-key');
    expect(createFinanceJsonProvider).toHaveBeenNthCalledWith(2, 'deepseek', 'test-ds-key');
  });
  it('supports the explicitly reversed pair without changing credential ownership', () => {
    vi.mocked(createFinanceJsonProvider).mockClear();
    const config = loadConfig({ ...official, FINANCE_RESEARCH_MODEL_PAIR: 'deepseek4-qwen38' });
    const pair = buildFinanceResearchPair(config.financeResearch)!;
    expect(pair.primary.name).toBe('finance-json-deepseek'); expect(pair.verifier.name).toBe('finance-json-qwen');
    expect(createFinanceJsonProvider).toHaveBeenNthCalledWith(1, 'deepseek', 'test-ds-key');
    expect(createFinanceJsonProvider).toHaveBeenNthCalledWith(2, 'qwen', 'test-qwen-key');
  });
  it.each(['', 'disabled', 'qwen38-deepseek4 ', 'qwen38-qwen38'])('rejects unsupported explicit setting %j', value => {
    expect(() => loadConfig({ ...official, FINANCE_RESEARCH_MODEL_PAIR: value })).toThrow('FINANCE_RESEARCH_CONFIGURATION_INVALID');
  });
  it.each([
    { PRIMARY_PROVIDER: 'mock' }, { VERIFIER_PROVIDER: 'anthropic' },
    { PRIMARY_BASE_URL: undefined }, { VERIFIER_BASE_URL: undefined },
    { PRIMARY_BASE_URL: 'https://api.deepseek.com.evil.invalid' },
    { PRIMARY_BASE_URL: 'https://api.deepseek.com@evil.invalid' },
    { PRIMARY_BASE_URL: 'http://api.deepseek.com' },
    { VERIFIER_BASE_URL: 'https://api.deepseek.com' },
    { VERIFIER_BASE_URL: 'https://dashscope.aliyuncs.com/compatible-mode/v1?key=not-a-key' },
    { PRIMARY_API_KEY: '   ' }, { VERIFIER_API_KEY: '   ' },
  ])('refuses provider/credential/host ambiguity without reflecting values: %j', change => {
    expect(() => loadConfig({ ...official, ...change, FINANCE_RESEARCH_MODEL_PAIR: 'qwen38-deepseek4' })).toThrow(/^FINANCE_RESEARCH_CONFIGURATION_INVALID$/);
  });
  it('accepts only the exact alternate official DeepSeek /v1 path and trailing slash', () => {
    expect(loadConfig({ ...official, PRIMARY_BASE_URL: 'https://api.deepseek.com/v1/', FINANCE_RESEARCH_MODEL_PAIR: 'qwen38-deepseek4' }).financeResearch?.pair).toBe('qwen38-deepseek4');
  });
});
