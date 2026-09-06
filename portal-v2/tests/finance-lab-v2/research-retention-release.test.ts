import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import manifest from '../../lib/finance-lab-v2/research-retention/release-manifest.json';
import { RESEARCH_RELEASE_DIGEST } from '../../lib/finance-lab-v2/research-retention/release';
import { EXTENDED_SKILLS } from '../../lib/finance-lab-v2/catalog';
import { researchModelId } from '../../lib/finance-lab-v2/research-retention/service';
import { RESEARCH_METHODS } from '../../../research-backend/src/finance-lab-v2/methods';
import sourceSnapshot from '../../lib/finance-lab-v2/research-source/snapshot.json';
it('pins the bounded validation/rendering sources and exact fourteen model identities', () => {
  const hash = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
  expect(manifest.files.map(f => f.path)).toEqual([
    ...sourceSnapshot.files.map(f => 'portal-v2/lib/finance-lab-v2/research-source/' + f.path),
    'portal-v2/lib/finance-lab-v2/catalog.ts',
    'portal-v2/lib/finance-lab-v2/research-retention/artifact.ts',
    'portal-v2/lib/finance-lab-v2/research-retention/index.ts',
    'portal-v2/lib/finance-lab-v2/research-retention/service.ts',
    'portal-v2/lib/playground/trial-contract.ts',
  ].sort());
  expect(manifest.files).toHaveLength(14);
  expect(manifest.files.map(f => f.path)).toEqual([...manifest.files.map(f => f.path)].sort());
  for (const file of manifest.files) expect(hash(readFileSync(resolve(process.cwd(), '..', file.path))), file.path).toBe(file.sha256);
  expect('sha256:' + hash(JSON.stringify(manifest.files))).toBe(manifest.digest);
  expect(RESEARCH_RELEASE_DIGEST).toBe(manifest.digest);
  const ids = EXTENDED_SKILLS.filter(s => s.kind === 'research').map(s => s.id).sort();
  expect(ids).toEqual(Object.keys(RESEARCH_METHODS).sort());
  expect(ids).toHaveLength(14); expect(new Set(ids.map(researchModelId)).size).toBe(14);
});
