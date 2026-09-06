import { expect, it } from 'vitest';
import { FINANCE_LAB_MODELS, financeLabModel, financeLabRunLink } from '@/lib/runs/finance-lab-routing';
import { MODEL_AUTHZ, resolveModelAccess } from '@/lib/access/authz';
import { classifyFeatureRequest } from '@/lib/activity';
import { EXTENDED_SKILLS } from '@/lib/finance-lab-v2/catalog';

it('maps exactly nineteen candidate identities without importing a server kernel', () => {
  expect(FINANCE_LAB_MODELS).toHaveLength(19);
  expect(FINANCE_LAB_MODELS.map(m => m.skillId).sort()).toEqual(EXTENDED_SKILLS.map(s => s.id).sort());
  expect(financeLabModel('finance-lab-research-unknown')).toBeUndefined();
  expect(financeLabRunLink({ id: 'not-a-run-id', modelId: FINANCE_LAB_MODELS[0].id })).toBeNull();
});
it.each(EXTENDED_SKILLS)('$id requires its canonical skill grant, never another capability or direct model grant', skill => {
  const model = FINANCE_LAB_MODELS.find(m => m.skillId === skill.id)!;
  const subject = { userId: 'u', role: null, status: 'active' as const };
  expect(MODEL_AUTHZ[model.id]).toMatchObject({ skillId: skill.id, skillOnly: true });
  expect(resolveModelAccess([{ resourceKind: 'skill', resourceId: skill.id, effect: 'allow' }], subject, model.id)).toBe(true);
  expect(resolveModelAccess([{ resourceKind: 'model', resourceId: model.id, effect: 'allow' }], subject, model.id)).toBe(false);
  expect(resolveModelAccess([{ resourceKind: 'skill', resourceId: 'unknown.skill', effect: 'allow' }], subject, model.id)).toBe(false);
  expect(resolveModelAccess([{ resourceKind: 'skill', resourceId: skill.id, effect: 'allow' }, { resourceKind: 'skill', resourceId: skill.id, effect: 'deny' }], subject, model.id)).toBe(false);
  const runId = '11111111-1111-4111-8111-111111111111';
  expect(financeLabRunLink({ id: runId, modelId: model.id })).toBe(`/finance/lab?skill=${encodeURIComponent(skill.id)}&runId=${runId}`);
  const route = `/api/finance/lab/${skill.kind === 'research' ? 'research' : 'calculations'}`;
  expect(classifyFeatureRequest('POST', route, new URLSearchParams({ skillId: skill.id, private: 'must-not-log' }))).toEqual({ event_kind: 'feature_request', route, http_method: 'POST', resource_type: 'skill', resource_id: skill.id });
});
it('usage classification ignores unknown, duplicate and mismatched query identities', () => {
  for (const query of ['skillId=unknown', 'skillId=equity.dcf-workbook&skillId=finance.macro-tracker', 'skillId=research.company-deep-report']) {
    expect(classifyFeatureRequest('POST', '/api/finance/lab/calculations', new URLSearchParams(query))?.resource_type).not.toBe('skill');
  }
});
