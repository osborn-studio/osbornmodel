import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import manifest from '@/lib/finance-kernels/company-update/manifest.json';
it('pins cloud kernel, fixture, license and server routes with release identity in 0026',()=>{
 const hash=createHash('sha256');
 for(const file of manifest.files){hash.update(file+'\0');hash.update(readFileSync(new URL('../../lib/finance-kernels/company-update/'+file,import.meta.url)));hash.update('\0');}
 expect('sha256:'+hash.digest('hex')).toBe(manifest.digest);
 expect(manifest.sourceCommit).toBe('49c72dd654204251a38de06cdd85e84dde2b287d');
 const sql=readFileSync(new URL('../../supabase/migrations/0026_finance_company_update.sql',import.meta.url),'utf8');expect(sql).toContain(manifest.digest);expect(sql).toContain('research.company-update');expect(sql).toContain('baseline.user_id is distinct from new.user_id');expect(sql).toContain('baseline.output_hash is distinct from');expect(sql).toContain('before insert on public.model_runs');
 const upstream=readFileSync(new URL('../../lib/finance-kernels/company-update/upstream.ts',import.meta.url),'utf8');expect(createHash('sha256').update(upstream).digest('hex')).toBe(manifest.upstreamExtractionHash);expect(upstream).not.toContain('buildEarnings');expect(upstream).not.toContain('buildEvent');
});
