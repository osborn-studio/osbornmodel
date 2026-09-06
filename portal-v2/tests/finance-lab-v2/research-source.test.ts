import { createHash } from 'node:crypto';
import { readFileSync, existsSync, readdirSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

const files = ['finance-lab-v2/analytics.ts', 'finance-lab-v2/engine.ts', 'finance-lab-v2/evidence.ts', 'finance-lab-v2/methods.ts', 'finance-lab-v2/render.ts', 'finance-lab-v2/report-contract.ts', 'finance-lab-v2/result.ts', 'finance-lab-v2/samples.ts', 'providers/types.ts'];
const packagedRoot = resolve('lib/finance-lab-v2/research-source');
const canonicalRoot = resolve('../research-backend/src');
const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

it('packages exactly the nine allowlisted canonical source files byte-for-byte with content pins', () => {
  const shipped = readdirSync(packagedRoot, { recursive: true }).filter(p => typeof p === 'string' && p.endsWith('.ts')).sort();
  expect(shipped).toEqual(files);
  const expected = files.map(path => {
    const bytes = readFileSync(resolve(canonicalRoot, path));
    expect(existsSync(resolve(packagedRoot, path)), path).toBe(true);
    expect(readFileSync(resolve(packagedRoot, path)).equals(bytes), path).toBe(true);
    return { path, sha256: hash(bytes) };
  });
  const manifest = JSON.parse(readFileSync(resolve(packagedRoot, 'snapshot.json'), 'utf8'));
  expect(manifest.files).toEqual(expected);
  expect(manifest.digest).toBe(`sha256:${hash(JSON.stringify(expected))}`);
});

it('keeps every packaged dependency inside the portal except the Node crypto builtin', () => {
  for (const path of files) {
    const source = readFileSync(resolve(packagedRoot, path), 'utf8');
    for (const [, specifier] of source.matchAll(/(?:from\s*|import\s*\()\s*['"]([^'"]+)['"]/g)) {
      if (specifier === 'node:crypto') continue;
      expect(specifier.startsWith('.'), `${path}: ${specifier}`).toBe(true);
      const dependency = resolve(dirname(path), `${specifier}.ts`);
      expect(files.map(f => resolve(f)), `${path}: ${specifier}`).toContain(dependency);
    }
  }
  for (const file of ['artifact.ts', 'service.ts']) {
    const source = readFileSync(resolve('lib/finance-lab-v2/research-retention', file), 'utf8');
    expect(source).not.toContain('research-backend');
    expect(source).toContain('../research-source/finance-lab-v2/');
  }
});

it('offers a read-only sync check for release preparation', () => {
  expect(execFileSync(process.execPath, [resolve('scripts/sync-finance-research-source.mjs'), '--check'], { encoding: 'utf8' })).toContain('Research source snapshot matches');
});

it('sync repairs drift mechanically while check mode fails without overwriting it', () => {
  const fixture = mkdtempSync(resolve(tmpdir(), 'finance-research-sync-'));
  try {
    const script = resolve(fixture, 'portal-v2/scripts/sync-finance-research-source.mjs');
    mkdirSync(dirname(script), { recursive: true });
    copyFileSync(resolve('scripts/sync-finance-research-source.mjs'), script);
    for (const path of files) {
      const destination = resolve(fixture, 'research-backend/src', path);
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(resolve(canonicalRoot, path), destination);
    }
    execFileSync(process.execPath, [script]);
    const copied = resolve(fixture, 'portal-v2/lib/finance-lab-v2/research-source', files[0]);
    writeFileSync(copied, 'deliberately drifted test fixture');
    expect(() => execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' })).toThrow();
    expect(readFileSync(copied, 'utf8')).toBe('deliberately drifted test fixture');
    execFileSync(process.execPath, [script]);
    expect(readFileSync(copied).equals(readFileSync(resolve(canonicalRoot, files[0])))).toBe(true);
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});
