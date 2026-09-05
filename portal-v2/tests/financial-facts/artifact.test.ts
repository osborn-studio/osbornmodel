import {it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import manifest from '@/lib/finance-kernels/financial-facts/manifest.json';
import {SKILLS} from '@/lib/finance-kernels/financial-facts';
it('pins all shared cloud kernel/adapter bytes and the three additive version identities',()=>{
 const hash=createHash('sha256');
 for(const file of manifest.files){hash.update(file+'\0');hash.update(readFileSync(new URL('../../lib/finance-kernels/financial-facts/'+file,import.meta.url)));hash.update('\0');}
 expect('sha256:'+hash.digest('hex')).toBe(manifest.digest);expect(manifest.sourceCommit).toBe('49c72dd654204251a38de06cdd85e84dde2b287d');
 const sql=readFileSync(new URL('../../supabase/migrations/0024_finance_financial_facts.sql',import.meta.url),'utf8');
 for(const skill of SKILLS){expect(manifest.versions[skill]).toBe('1.0.0');expect(sql).toContain(skill);expect(sql).toContain(skill.replace('.','-'));}
 expect(sql).toContain(manifest.digest);expect(sql).toContain('before insert on public.model_runs');expect(sql).not.toContain('create table');
 const license=readFileSync(new URL('../../lib/finance-kernels/financial-facts/LICENSE',import.meta.url));expect(createHash('sha256').update(license).digest('hex')).toBe('e810e45844a8e38c14c3098b2f086b5a9a10843bc0745e06982215724335dc48');
});
it('cloud implementation has no external fetch, local dependency or unrelated research subsystem',()=>{
 for(const file of manifest.files.filter(f=>f.endsWith('.ts'))){const source=readFileSync(new URL('../../lib/finance-kernels/financial-facts/'+file,import.meta.url),'utf8');expect(source).not.toMatch(/fetch\(|localhost|127\.0\.0\.1|\/Volumes\/|child_process|buildIndustryImpactCommentary|buildCompanyUpdateDelta/);}
});

it("freezes the exact minimum extraction bytes independently of manifest updates",()=>{
 expect(createHash('sha256').update(readFileSync(new URL('../../lib/finance-kernels/financial-facts/analysis-contract.ts',import.meta.url))).digest('hex')).toBe('57ae54a7ba33677fd33004f2eab81b974acd04d5abbf0addf743e6c1c9539a91');
 expect(createHash('sha256').update(readFileSync(new URL('../../lib/finance-kernels/financial-facts/update-contract.ts',import.meta.url))).digest('hex')).toBe('7b16d871f7e44f1537fe9505b524b790ec55c763f5c24f3b8f0063c5cfba9983');
});
