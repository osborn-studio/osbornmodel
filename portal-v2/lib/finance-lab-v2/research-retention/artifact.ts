import { z } from 'zod';
import { isResearchSkill } from '../catalog';
import { validateResearchInput } from '../../../../research-backend/src/finance-lab-v2/engine';
import { validateResearchResult } from '../../../../research-backend/src/finance-lab-v2/result';
import { canonicalJson, hashValue, record } from '../../../../research-backend/src/finance-lab-v2/evidence';
import type { ResearchResult } from '../../../../research-backend/src/finance-lab-v2/engine';

export interface ResearchArtifact {
  schema: 'finance-research-artifact/v2'; jobId: string; ownerId: string; skillId: string;
  version: '2.0.0-supplied-source'; input: Record<string, unknown>; inputHash: string;
  status: 'done'; result: ResearchResult; artifactHash: string; reportAvailable: true;
}
export class RetentionError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
export function validateArtifact(raw: unknown): ResearchArtifact {
  try {
    if (canonicalJson(raw).length > 2_000_000) throw new Error('budget');
    const a = record(raw, ['schema', 'jobId', 'ownerId', 'skillId', 'version', 'input', 'inputHash', 'status', 'result', 'artifactHash', 'reportAvailable'], 'artifact');
    z.string().uuid().parse(a.jobId); z.string().uuid().parse(a.ownerId);
    if (a.schema !== 'finance-research-artifact/v2' || a.status !== 'done' || a.reportAvailable !== true || a.version !== '2.0.0-supplied-source' || typeof a.skillId !== 'string' || !isResearchSkill(a.skillId)) throw new Error('contract');
    const input = validateResearchInput(a.input), result = validateResearchResult(a.result);
    if (input.skillId !== a.skillId || result.skillId !== a.skillId || input.packet.hash !== result.packet.hash || input.mode !== result.mode || input.derivedFromSampleId !== result.derivedFromSampleId || a.inputHash !== hashValue(a.input)) throw new Error('input mismatch');
    const { artifactHash, reportAvailable: _, ...body } = a;
    if (artifactHash !== hashValue(body)) throw new Error('hash');
    return structuredClone(raw) as ResearchArtifact;
  } catch { throw new RetentionError(409, 'INVALID_RESEARCH_ARTIFACT'); }
}
