import 'server-only';
import { assertEntitled } from '@/lib/auth-server';
import { serverOwnerRunHistory, serverRunStore, serverTrialEventStore } from '@/lib/runs/server';
import { extendedEnabled, isResearchSkill } from '../catalog';
import { createResearchRetention, RetentionError } from './service';
export type { SavedResearch } from './service';
async function service(userId: string, skillId: string) {
  if (!isResearchSkill(skillId)) throw new RetentionError(422, 'UNKNOWN_RESEARCH_SKILL');
  const user = await assertEntitled('skill', skillId);
  if (user.id !== userId) throw new RetentionError(403, 'RESEARCH_OWNER_MISMATCH');
  if (!extendedEnabled(skillId)) throw new RetentionError(503, 'RESEARCH_DISABLED');
  return createResearchRetention({ runs: serverRunStore(), history: await serverOwnerRunHistory(), events: await serverTrialEventStore() });
}
/** Only call with the fixed authenticated backend's completed artifact, never a submitted client artifact. */
export async function retainResearchArtifact(userId: string, skillId: string, artifact: unknown) { return (await service(userId, skillId)).retain(userId, skillId, artifact); }
export async function getResearchRun(userId: string, skillId: string, runId: string) { return (await service(userId, skillId)).get(userId, skillId, runId); }
export async function listResearchRuns(userId: string, skillId: string, options: { cursor?: string; limit?: number } = {}) { return (await service(userId, skillId)).list(userId, skillId, options); }
export async function researchRunEvent(userId: string, skillId: string, runId: string, input: { kind: 'feedback'; rating: 'helpful' | 'not-helpful'; comment: string } | { kind: 'export'; format: 'json' | 'html' }) { return (await service(userId, skillId)).event(userId, skillId, runId, input); }
