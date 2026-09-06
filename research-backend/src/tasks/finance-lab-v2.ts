import type { JobRow } from '../storage/port';
import type { PipelineDeps } from '../pipeline/run';
import type { ResearchTask } from './types';
import { ENGINE_VERSION, RESEARCH_DEADLINE_MS, runGroundedResearch, validateResearchInput, type ResearchResult } from '../finance-lab-v2/engine';
import { renderResearchHtml } from '../finance-lab-v2/render';
import { canonicalJson, fail, hashValue, record, ResearchError } from '../finance-lab-v2/evidence';
import { isResearchSkillId, RESEARCH_METHODS, type ResearchSkillId } from '../finance-lab-v2/methods';
import { validateResearchResult } from '../finance-lab-v2/result';

export const FINANCE_ARTIFACT_SECTION = 'finance-research-artifact/v2';
export interface FinanceArtifact {
  schema: typeof FINANCE_ARTIFACT_SECTION; jobId: string; ownerId: string; skillId: ResearchSkillId; version: string;
  input: Record<string, unknown>; inputHash: string; status: 'done'; result: ResearchResult; artifactHash: string;
}
export function financeSkillForTask(taskType: string): ResearchSkillId | null {
  if (!taskType.startsWith('finance-lab:')) return null;
  const id = taskType.slice('finance-lab:'.length);
  return isResearchSkillId(id) ? id : null;
}
export function getFinanceTask(taskType: string): ResearchTask | undefined {
  const skillId = financeSkillForTask(taskType);
  if (!skillId) return undefined;
  return {
    id: taskType, label: RESEARCH_METHODS[skillId].title,
    validateInput(input) {
      try {
        const checked = validateResearchInput(input);
        if (checked.skillId !== skillId) fail('SKILL_MISMATCH', 'Task type and input skill must match');
        return { ok: true, value: JSON.parse(canonicalJson(input)) as Record<string, unknown> };
      } catch (error) { return { ok: false, error: error instanceof ResearchError ? `${error.code}: ${error.message}` : 'INVALID_FINANCE_INPUT: Source packet is invalid' }; }
    },
    async plan() { throw new ResearchError('WRONG_PIPELINE', 'Finance research requires the retained-evidence pipeline'); },
  };
}
export function parseFinanceArtifact(serialized: string | null, job: JobRow): FinanceArtifact {
  if (!serialized || serialized.length > 2_000_000) fail('INVALID_ARTIFACT', 'Retained research artifact is missing or exceeds its budget');
  let raw: unknown;
  try { raw = JSON.parse(serialized); } catch { fail('INVALID_ARTIFACT', 'Retained artifact is not valid JSON'); }
  const value = record(raw, ['schema', 'jobId', 'ownerId', 'skillId', 'version', 'input', 'inputHash', 'status', 'result', 'artifactHash'], 'artifact');
  const { artifactHash, ...unsigned } = value;
  if (artifactHash !== hashValue(unsigned) || value.schema !== FINANCE_ARTIFACT_SECTION || value.version !== ENGINE_VERSION || value.status !== 'done') fail('INVALID_ARTIFACT', 'Retained artifact version or content hash mismatch');
  if (value.jobId !== job.id || value.ownerId !== job.owner_id || value.skillId !== financeSkillForTask(job.task_type) || !job.owner_id) fail('INVALID_ARTIFACT', 'Retained artifact does not belong to this job and owner');
  const input = validateResearchInput(value.input);
  const result = validateResearchResult(value.result);
  if (!result || typeof result !== 'object') fail('INVALID_ARTIFACT', 'Retained result is missing');
  const { outputHash, ...resultBody } = result;
  if (value.inputHash !== hashValue(value.input) || value.inputHash !== hashValue(JSON.parse(job.input_json ?? 'null')) || outputHash !== hashValue(resultBody) || result.schema !== 'finance-research-result/v2' || result.skillId !== input.skillId || result.packet?.hash !== input.packet.hash || result.runtime?.engineVersion !== ENGINE_VERSION) fail('INVALID_ARTIFACT', 'Retained input/result provenance mismatch');
  return value as unknown as FinanceArtifact;
}
/** Existing durable worker supplies fenced storage; no second queue or database schema. */
export async function runFinanceLabJob(job: JobRow, deps: PipelineDeps): Promise<void> {
  const lost = () => deps.abort?.aborted === true;
  if (lost() || job.status === 'done' || job.status === 'cancelled') return;
  try {
    if (!job.owner_id) fail('OWNER_REQUIRED', 'Finance research jobs require an authenticated owner');
    const pair = deps.financeResearch;
    if (!pair?.primary || !pair.verifier) fail('PROVIDER_CONFIGURATION_REQUIRED', 'Finance research requires its explicitly configured cloud model pair');
    const skillId = financeSkillForTask(job.task_type);
    const rawInput: unknown = JSON.parse(job.input_json ?? 'null');
    const checked = getFinanceTask(job.task_type)?.validateInput(rawInput);
    if (!skillId || !checked?.ok) fail('INVALID_FINANCE_INPUT', 'Stored source packet does not match its finance task');
    if (lost()) return;
    await deps.db.updateJob(job.id, { status: 'running', stage: 'evidence-review', progress: 0, error: null });
    const result = await runGroundedResearch(checked.value, { primary: pair.primary, verifier: pair.verifier, signal: deps.abort, timeoutMs: Math.min(deps.jobTimeoutMs, RESEARCH_DEADLINE_MS) });
    if (lost()) return;
    const body = { schema: FINANCE_ARTIFACT_SECTION as typeof FINANCE_ARTIFACT_SECTION, jobId: job.id, ownerId: job.owner_id, skillId, version: ENGINE_VERSION, input: checked.value, inputHash: hashValue(checked.value), status: 'done' as const, result };
    const artifact: FinanceArtifact = { ...body, artifactHash: hashValue(body) };
    await deps.db.saveSection({ job_id: job.id, idx: 0, title: FINANCE_ARTIFACT_SECTION, draft_md: canonicalJson(artifact), verify_status: 'ai-reviewed-not-human-verified', verify_notes: canonicalJson({ reviewLabel: result.reviewLabel, coverage: result.coverage }), citations_json: canonicalJson(result.facts.flatMap(f => f.evidence)) });
    if (lost()) return;
    await deps.db.saveReport(job.id, renderResearchHtml(result, { runId: job.id }));
    if (lost()) return;
    await deps.db.updateJob(job.id, { status: 'done', stage: 'report', progress: RESEARCH_METHODS[skillId].obligations.length });
  } catch (error) {
    if (lost() || (error && typeof error === 'object' && 'code' in error && error.code === 'LEASE_LOST')) return;
    // Never persist raw provider errors, source excerpts, credentials or stack traces.
    const code = error instanceof ResearchError ? error.code : 'FINANCE_RESEARCH_FAILED';
    await deps.db.updateJob(job.id, { status: 'failed', error: `${code}: Research could not be accepted. Review the source packet or retry the job.`, stage: null });
  }
}
