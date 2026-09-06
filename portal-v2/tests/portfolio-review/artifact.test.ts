import {it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import manifest from '@/lib/finance-kernels/portfolio-review/manifest.json';
import {SKILLS} from '@/lib/finance-kernels/portfolio-review';
it('pins all shared cloud kernel/adapter bytes and the three additive version identities',()=>{
 const hash=createHash('sha256');
 for(const file of manifest.files){hash.update(file+'\0');hash.update(readFileSync(new URL('../../lib/finance-kernels/portfolio-review/'+file,import.meta.url)));hash.update('\0');}
 expect('sha256:'+hash.digest('hex')).toBe(manifest.digest);expect(manifest.sourceCommit).toBe('49c72dd654204251a38de06cdd85e84dde2b287d');
 const sql=readFileSync(new URL('../../supabase/migrations/0025_finance_portfolio_review.sql',import.meta.url),'utf8');
 for(const skill of SKILLS){expect(manifest.versions[skill]).toBe('1.0.0');expect(sql).toContain(skill);expect(sql).toContain(skill.replace('.','-'));}
 expect(sql).toContain(manifest.digest);expect(sql).toContain('before insert on public.model_runs');expect(sql).not.toContain('create table');
 const license=readFileSync(new URL('../../lib/finance-kernels/portfolio-review/LICENSE',import.meta.url));expect(createHash('sha256').update(license).digest('hex')).toBe('e810e45844a8e38c14c3098b2f086b5a9a10843bc0745e06982215724335dc48');
});
it('cloud implementation has no external fetch, local dependency or unrelated research subsystem',()=>{
 for(const file of manifest.files.filter(f=>f.endsWith('.ts'))){const source=readFileSync(new URL('../../lib/finance-kernels/portfolio-review/'+file,import.meta.url),'utf8');expect(source).not.toMatch(/fetch\(|localhost|127\.0\.0\.1|\/Volumes\/|child_process|buildIndustryImpactCommentary|buildCompanyUpdateDelta/);}
});

it("freezes minimum extracted bytes independently of the release manifest",()=>{
expect(createHash('sha256').update(readFileSync(new URL('../../lib/finance-kernels/portfolio-review/transaction.ts',import.meta.url))).digest('hex')).toBe('b9d4bc633bb657790b6163fd5e1c31720a91a088294e2a752e5780eefb89f2db');
expect(createHash('sha256').update(readFileSync(new URL('../../lib/finance-kernels/portfolio-review/diagnosis.ts',import.meta.url))).digest('hex')).toBe('b08736b1c2f9708ddb05437aca1a6b9ab48c80a9f4013e0fe3d36aaed8b07a4c');
expect(createHash('sha256').update(readFileSync(new URL('../../lib/finance-kernels/portfolio-review/pnl.ts',import.meta.url))).digest('hex')).toBe('f81765bf6a807b1d3d62c3a5a481b9453e07804fd43c5f254ecb5948e0ea0d95');
expect(createHash('sha256').update(readFileSync(new URL('../../lib/finance-kernels/portfolio-review/review.ts',import.meta.url))).digest('hex')).toBe('4e8549e689f025b16a3b821b0ff2ab7593ba6710ef4d136ffa4dd66eaa909162');
expect(createHash('sha256').update(readFileSync(new URL('../../lib/finance-kernels/portfolio-review/types.ts',import.meta.url))).digest('hex')).toBe('189d4b7f1534fd8e0833fda23936c519611c6d3a0347fe0b493d42f163128e48');
expect(createHash('sha256').update(readFileSync(new URL('../../lib/finance-kernels/portfolio-review/transaction-comps-demo.json',import.meta.url))).digest('hex')).toBe('34c9fc313336bfe0dd3ee5570e917dabb91203ea0807a51e877fe90fd4d1a002');
});
