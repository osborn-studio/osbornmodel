#!/usr/bin/env node
// Development/release preparation only. Never imported by the deployed application.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const portalRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const canonicalRoot = resolve(portalRoot, '../research-backend/src');
const packagedRoot = resolve(portalRoot, 'lib/finance-lab-v2/research-source');
const files = [
  'finance-lab-v2/analytics.ts', 'finance-lab-v2/engine.ts',
  'finance-lab-v2/evidence.ts', 'finance-lab-v2/methods.ts',
  'finance-lab-v2/render.ts', 'finance-lab-v2/report-contract.ts',
  'finance-lab-v2/result.ts', 'finance-lab-v2/samples.ts', 'providers/types.ts',
];
if (process.argv.slice(2).some(arg => arg !== '--check')) throw new Error('Usage: node scripts/sync-finance-research-source.mjs [--check]');
const checkOnly = process.argv.includes('--check');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
// Read every canonical file before writing any destination, failing on incomplete inputs.
const snapshot = files.map(path => ({ path, bytes: readFileSync(resolve(canonicalRoot, path)) }));
const entries = snapshot.map(({ path, bytes }) => ({ path, sha256: hash(bytes) }));
const manifest = `${JSON.stringify({ schema: 'finance-research-source-snapshot/1', canonicalRoot: 'research-backend/src', files: entries, digest: `sha256:${hash(JSON.stringify(entries))}` }, null, 2)}\n`;
const outputs = [...snapshot, { path: 'snapshot.json', bytes: Buffer.from(manifest) }];
for (const { path, bytes } of outputs) {
  const destination = resolve(packagedRoot, path);
  if (checkOnly) {
    let actual;
    try { actual = readFileSync(destination); } catch { throw new Error(`Missing research snapshot: ${path}. Run the sync command before release.`); }
    if (!actual.equals(bytes)) throw new Error(`Research snapshot drift: ${path}. Run the sync command, review changes and refresh release pins.`);
  } else {
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, bytes);
  }
}
// Catch a concurrent canonical edit instead of reporting a misleading successful sync.
for (const { path, bytes } of snapshot) {
  if (!readFileSync(resolve(canonicalRoot, path)).equals(bytes)) throw new Error(`Canonical source changed during sync: ${path}. Retry after the source edit completes.`);
}
console.log(checkOnly ? 'Research source snapshot matches all nine canonical files.' : 'Synced nine research source files byte-for-byte. Review and refresh release pins before deployment.');
