import { assertEntitled } from '@/lib/auth-server';
import { HistoryError, type RunDetail } from './history';
import { financeLabRunModel, financeLabRunLink, financeLabActionLabel } from './finance-lab-routing';

/** Generic history exposes only an owner-authorized handoff; the Lab reader verifies full evidence. */
export async function authorizeFinanceLabHistory(run: RunDetail, ownerId: string) {
  const model = financeLabRunModel(run);
  if (!model) return null;
  if (run.userId !== ownerId || run.modelId !== model.id || run.skillId !== model.skillId) throw new HistoryError('RUN_NOT_FOUND', 404, '运行记录不存在', false);
  await assertEntitled('skill', model.skillId);
  return { skillId: model.skillId, modelId: model.id, title: model.name, kind: model.kind, href: financeLabRunLink(run), actionLabel: financeLabActionLabel(model.kind) };
}
