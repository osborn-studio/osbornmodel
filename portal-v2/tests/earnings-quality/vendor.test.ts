import { it,expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import manifest from '@/lib/earnings-quality/vendor/manifest.json';
import fixtures from '@/lib/earnings-quality/vendor/quality-fixtures.json';
import { analyzeEarnings } from '@/lib/earnings-quality/vendor/earnings-quality.mjs';
it('pins canonical source and exact file digests, never mutable main',()=>{
 expect(manifest.sourceCommit).toMatch(/^[a-f0-9]{40}$/);
 for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(join(process.cwd(),'lib/earnings-quality/vendor',file.name))).digest('hex')).toBe(file.sha256);
 expect(createHash('sha256').update(JSON.stringify(manifest.files)).digest('hex')).toBe(manifest.sha256);
});
for(const fixture of fixtures.cases)it(`runs canonical ${fixture.id}`,()=>{
 const output=analyzeEarnings(fixture.input);
 expect(output.current.cashConversion.value).toBeCloseTo(fixture.expected.cashConversion,12);
 expect(output.current.netMargin.value).toBeCloseTo(fixture.expected.currentNetMargin,12);
 expect(output.cashRelation.relation).toBe(fixture.expected.cashRelation);
});
