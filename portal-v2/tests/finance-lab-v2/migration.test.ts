import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { MODEL_IDS, KERNEL_DIGEST, VERSION } from '@/lib/finance-lab-v2/server/contract';
import { EXTENDED_SKILLS } from '@/lib/finance-lab-v2/catalog';
import { RESEARCH_RELEASE_DIGEST } from '@/lib/finance-lab-v2/research-retention/release';
it('additive calculation seed pins exactly five identities without changing old releases or granting access', () => {
  const sql = readFileSync(resolve('supabase/migrations/0027_finance_lab_calculations.sql'), 'utf8');
  for (const [skillId, modelId] of Object.entries(MODEL_IDS)) { expect(sql).toContain(`'${skillId}'`); expect(sql).toContain(`'${modelId}'`); }
  expect(sql).toContain(KERNEL_DIGEST); expect(sql).toContain(`'${VERSION}'`);
  expect(sql).toContain('on conflict (model_id, version) do nothing');
  expect(sql).toContain('release identity mismatch');
  expect(sql).toContain('financeLabCalculation'); expect(sql).toContain("meta->>'memberId' is distinct from new.user_id::text");
  expect(sql).not.toMatch(/\b(drop|delete|truncate)\b/i);
  expect(sql).not.toContain('insert into public.access_grants');
  expect(sql).not.toContain('update public.model_versions');
});
it('additive research seed binds all fourteen exact skills and owner-scoped AI-reviewed artifacts',()=>{
 const sql=readFileSync(resolve('supabase/migrations/0028_finance_lab_research.sql'),'utf8');
 for(const skill of EXTENDED_SKILLS.filter(s=>s.kind==='research'))expect(sql).toContain(`'${skill.id}'`);
 expect(sql).toContain(RESEARCH_RELEASE_DIGEST);
 expect(sql).toContain('on conflict (model_id,version) do nothing');
 expect(sql).toContain('release identity mismatch');
 expect(sql).toContain("artifact->>'ownerId' is distinct from new.user_id::text");
 expect(sql).toContain("new.provenance_status is distinct from 'partial'");
 expect(sql).toContain("artifact->'result' is distinct from new.result->'financeLabResearch'");
 expect(sql).not.toMatch(/\b(drop|delete|truncate)\b/i);
 expect(sql).not.toContain('insert into public.access_grants');
 expect(sql).not.toContain('update public.model_versions');
});
