/** Host validation for frozen finance kernels. No release bytes are rewritten. */
import { canonicalDigest } from '@/lib/engine/digest';
import { FINANCE_CAPABILITIES, type FinanceCapabilityId } from '@/lib/playground/finance-registry';
import { readTrialMetadata } from './trial-metadata';
import type { RunDetail } from './history';
import { savedComps } from '@/lib/finance-kernels/trading-comps/runtime';
import { calculate as comps, sampleInput as compsSample } from '@/lib/finance-kernels/trading-comps';
import { savedOnePager, validateReferences } from '@/lib/finance-kernels/company-onepager/runtime';
import { calculate as onepager, sampleInput as onepagerSample } from '@/lib/finance-kernels/company-onepager';
import { savedForecast } from '@/lib/finance-kernels/three-statement/runtime';
import { savedFacts } from '@/lib/finance-kernels/financial-facts/runtime';
import { isFactSkill } from '@/lib/finance-kernels/financial-facts/schema';
import { savedReview } from '@/lib/finance-kernels/portfolio-review/runtime';
import { isReviewSkill } from '@/lib/finance-kernels/portfolio-review/schema';
import { savedUpdate } from '@/lib/finance-kernels/company-update/runtime';

export class FinanceIntegrityError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const FINANCE_MODELS: Readonly<Record<FinanceCapabilityId, string>> = {
  'equity.trading-comps': 'finance-trading-comps',
  'research.company-onepager': 'finance-company-onepager',
  'finance.three-statement-forecast': 'finance-three-statement',
  'finance.data-search': 'finance-data-search',
  'finance.earnings-interpretation': 'finance-earnings-interpretation',
  'finance.operating-analysis': 'finance-operating-analysis',
  'equity.transaction-comps': 'equity-transaction-comps',
  'finance.portfolio-diagnosis': 'finance-portfolio-diagnosis',
  'finance.investment-review': 'finance-investment-review',
  'research.company-update': 'finance-company-update',
};
/** Either identifier marks a finance row; a mismatched pair must never fall through. */
export function financeSkillForRun(run: { modelId: string; skillId?: string | null }): FinanceCapabilityId | undefined {
  return FINANCE_CAPABILITIES.find(c => FINANCE_MODELS[c.skillId] === run.modelId || c.skillId === run.skillId)?.skillId;
}
type OwnReader = (owner: string, id: string) => Promise<RunDetail | null>;
async function equal(a: unknown, b: unknown) {
  if (await canonicalDigest(a) !== await canonicalDigest(b)) throw new FinanceIntegrityError(409, 'Saved finance evidence mismatch');
}
async function verifyFinanceRunImpl(run: RunDetail, owner: string, getOwn: OwnReader) {
  const skill = financeSkillForRun(run);
  if (!skill) return;
  if (run.userId !== owner || run.skillId !== skill || run.modelId !== FINANCE_MODELS[skill]) throw new FinanceIntegrityError(404, 'Run not found');
  if (!['active', 'retired'].includes(run.versionStatus)) throw new FinanceIntegrityError(409, 'Pinned finance release is unavailable');
  // Existing F4–F6 validators verify their complete deterministic envelopes and lineage.
  if (isFactSkill(skill)) { await savedFacts(run, owner, skill); return; }
  if (isReviewSkill(skill)) { await savedReview(run, owner, skill); return; }
  if (skill === 'research.company-update') { await savedUpdate(run, owner, getOwn); return; }
  const saved = skill === 'equity.trading-comps' ? savedComps(run, owner)
    : skill === 'research.company-onepager' ? await savedOnePager(run, owner) : await savedForecast(run, owner);
  const trial = readTrialMetadata(run)!;
  const digest = run.engineArtifactDigest;
  if (trial.mode === 'live' || trial.adapter.version !== '1.0.0' || trial.generator.kind !== 'deterministic' || trial.generator.implementation !== run.modelId || run.modelVersion !== '1.0.0' || run.inputSchemaVersion !== '1.0.0' || run.outputSchemaVersion !== '1.0.0') throw new FinanceIntegrityError(409, 'Saved finance version/mode mismatch');
  await equal(trial.version, { skillVersion: '1.0.0', engineVersion: '1.0.0', inputSchemaVersion: '1.0.0', outputSchemaVersion: '1.0.0', releaseDigest: digest });
  await equal(run.versionTuple, trial.version);
  await equal(await canonicalDigest(saved.input), run.hashes.input);
  await equal(trial.inputDigest, run.hashes.input);
  await equal(await canonicalDigest(run.result), run.hashes.output);
  await equal(run.resultDisplaySummary, run.result?.outputs);
  await equal(await canonicalDigest({ input: saved.input, mode: trial.mode, version: '1.0.0', digest, replayOf: run.replayOfRunId ?? null }), run.hashes.request);
  const expectedConfig = skill === 'equity.trading-comps'
    ? { decimals: savedComps(run, owner).input.decimals, kernelDigest: digest } : { kernelDigest: digest };
  await equal(run.effectiveConfig, expectedConfig);
  await equal(await canonicalDigest(expectedConfig), run.hashes.config);
  await equal(await canonicalDigest([]), run.hashes.snapshots);
  await equal(await canonicalDigest(run.sourceReferences), run.hashes.provenance);
  await equal(await canonicalDigest({ inputHash: run.hashes.input, outputHash: run.hashes.output, kernelDigest: digest }), run.hashes.executionManifest);
  if (skill === 'finance.three-statement-forecast') {
    const value = await savedForecast(run, owner);
    await equal(run.sourceReferences, value.input.sources.map(s => ({ id: s.id, title: s.title, locator: s.url })));
  }
  if (skill === 'equity.trading-comps') {
    const value = savedComps(run, owner);
    if (trial.mode === 'sample') await equal(value.input, compsSample);
    const output = comps(value.input);
    await equal(run.result, { outputs: { included: output.peers.length, excluded: output.excluded.length }, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [], warnings: output.gaps, tradingComps: output });
    const sources = [...new Set(value.input.peers.flatMap(p => p.source_document_ids))].map(id => ({ id, title: id }));
    await equal(trial.data, { mode: trial.mode === 'sample' ? 'synthetic' : 'user-provided', asOf: value.input.as_of, currency: value.input.currency, unit: value.input.unit, periods: [value.input.period_basis.ltm, value.input.period_basis.ntm], sources, gaps: output.gaps.map(s => s.slice(0, 256)) });
    await equal(run.sourceReferences, sources);
  }
  if (skill === 'research.company-onepager') {
    const value = await savedOnePager(run, owner);
    if (trial.mode === 'sample') await equal(value.input, onepagerSample);
    const output = onepager(value.input);
    await equal(run.result, { outputs: { metrics: value.input.key_metrics.length, valuation: value.input.valuation.length }, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [], warnings: output.gaps, companyOnepager: output });
    await equal(trial.data, { mode: trial.mode === 'sample' ? 'synthetic' : 'user-provided', asOf: value.input.as_of, currency: value.input.currency, unit: 'per-observation', periods: [...new Set([...value.input.key_metrics, ...value.input.valuation].map(m => m.observation.period))], sources: value.input.sources, gaps: output.gaps.map(s => s.slice(0, 256)) });
    await equal(run.sourceReferences, value.input.sources);
    await validateReferences(value.input, owner, getOwn);
  }
}

export async function verifyFinanceRun(run: RunDetail, owner: string, getOwn: OwnReader) {
  try { await verifyFinanceRunImpl(run, owner, getOwn); }
  catch (error) {
    if (error instanceof Error && 'status' in error) throw error;
    throw new FinanceIntegrityError(409, 'Saved finance evidence is invalid');
  }
}
