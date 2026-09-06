// LOCAL FINANCE-SCHEMA REHEARSAL ONLY. No connection URL/env credentials are read.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const portal = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const pgBin = '/opt/homebrew/opt/postgresql@17/bin';
const through = Number(process.argv.find(a => a.startsWith('--through='))?.split('=')[1] ?? 28);
assert([27, 28].includes(through), 'Only --through=27 or --through=28 is supported');
assert(process.argv.slice(2).every(a => /^--through=(27|28)$/.test(a)), 'No connection strings or arbitrary command options accepted');
const version = execFileSync(join(pgBin, 'postgres'), ['--version'], { encoding: 'utf8' }).trim();
assert.match(version, /PostgreSQL\) 17\./);
const migrationDir = resolve(portal, 'supabase/migrations');
const migrations = readdirSync(migrationDir).filter(p => /^\d{4}_.*\.sql$/.test(p) && Number(p.slice(0, 4)) <= through).sort();
for (let i = 1; i <= through; i++) assert(migrations.some(p => Number(p.slice(0, 4)) === i), `Migration ${i} missing; no successful rehearsal claim`);
const require = createRequire(resolve(portal, '../research-backend/package.json'));
const { Client } = require('pg');
const directory = mkdtempSync('/tmp/finance-pg17-');
const data = join(directory, 'data'), socket = join(directory, 'socket');
mkdirSync(socket, { mode: 0o700 });
const receipt = { proof: 'local PostgreSQL17 finance-schema rehearsal, NOT deployed Supabase proof', version, directory, omitted: ['0004_memory.sql: unchanged pgvector-only memory subsystem, no finance dependency'], applied: [], assertions: [], stopped: false };
let client;
const command = (name, args) => execFileSync(join(pgBin, name), args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const passed = name => receipt.assertions.push(name);
const hash = `sha256:${'1'.repeat(64)}`;
const owner = '11111111-1111-4111-8111-111111111111', other = '22222222-2222-4222-8222-222222222222';
async function role(name, actor = owner) {
  assert(['postgres', 'service_role', 'authenticated', 'anon'].includes(name));
  await client.query('reset role');
  await client.query(`set role ${name}`);
  await client.query("select set_config('request.jwt.claim.role',$1,false), set_config('request.jwt.claim.sub',$2,false)", [name, actor]);
}
function rpcArgs(versionRow, manifest) {
  return { p_user_id: owner, p_model_id: versionRow.model_id, p_expected_version: versionRow.version, p_idempotency_key: `local:${randomUUID()}`, p_status: 'succeeded', p_submitted_input: {}, p_effective_input: {}, p_defaults_applied: {}, p_effective_config: {}, p_request_hash: hash, p_input_hash: hash, p_output_hash: hash, p_config_hash: hash, p_snapshot_set_hash: hash, p_provenance_hash: hash, p_execution_manifest_hash: hash, p_result: {}, p_result_display_summary: {}, p_input_schema_version: versionRow.input_schema_version, p_output_schema_version: versionRow.output_schema_version, p_runtime_manifest: manifest, p_replay_of_run_id: null, p_replay_result: 'not_requested', p_provenance_status: 'partial', p_error_code: null, p_error_stage: null, p_safe_error_message: null, p_correlation_id: 'local-sql-rehearsal', p_skill_id: versionRow.definition_manifest.skillId };
}
async function record(args) {
  const entries = Object.entries(args);
  return (await client.query(`select public.record_model_run(${entries.map(([key], i) => `${key} => $${i + 1}`).join(',')}) as id`, entries.map(([, value]) => value !== null && typeof value === 'object' ? JSON.stringify(value) : value))).rows[0].id;
}
async function denied(name, action, pattern) {
  await assert.rejects(action, pattern); passed(name);
}
try {
  command('initdb', ['-D', data, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8']);
  // Empty listen_addresses disables TCP; private short Unix socket prevents touching existing services.
  command('pg_ctl', ['-D', data, '-l', join(directory, 'postgres.log'), '-o', `-c listen_addresses='' -c unix_socket_directories='${socket}' -c unix_socket_permissions=0700`, '-w', 'start']);
  client = new Client({ host: socket, port: 5432, user: 'postgres', database: 'postgres', password: 'unused-local-trust', ssl: false, connectionTimeoutMillis: 5000 });
  await client.connect();
  await client.query(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.role() returns text language sql stable as $$select nullif(current_setting('request.jwt.claim.role',true),'')$$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant select on auth.users to service_role;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;`);
  let baseline, baselineGrants;
  for (const file of migrations) {
    if (file.startsWith('0004_')) continue;
    const sql = readFileSync(join(migrationDir, file));
    // Real unchanged SQL via psql with ON_ERROR_STOP; no selective statement rewrites.
    command('psql', ['-X', '-h', socket, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', join(migrationDir, file)]);
    receipt.applied.push({ file, sha256: createHash('sha256').update(sql).digest('hex') });
    if (file.startsWith('0026_')) {
      baseline = (await client.query('select * from public.model_versions order by model_id,version')).rows;
      baselineGrants = (await client.query('select * from public.access_grants order by id')).rows;
    }
  }
  const oldRows = (await client.query("select * from public.model_versions where model_id not like 'finance-lab-%' order by model_id,version")).rows;
  assert.deepEqual(oldRows, baseline); passed('All pre-0027 model version rows unchanged after additive migrations');
  assert.deepEqual((await client.query('select * from public.access_grants order by id')).rows, baselineGrants); passed('No member grant changes from candidate migrations');
  const versions = (await client.query("select * from public.model_versions where model_id like 'finance-lab-%' order by model_id")).rows;
  assert.equal(versions.length, through === 28 ? 19 : 5); passed('Exact additive candidate count');
  let researchSqlFixture;
  if (through === 28) {
    const { build } = createRequire(resolve(portal, 'package.json'))('esbuild');
    const fixture = await build({ entryPoints: [resolve(portal, 'scripts/finance-lab-v2/research-sql-fixture.ts')], bundle: true, platform: 'node', format: 'esm', write: false, alias: { '@': portal }, plugins: [{ name: 'local-server-only-marker', setup(builder) { builder.onResolve({ filter: /^server-only$/ }, () => ({ path: 'server-only', namespace: 'local-marker' })); builder.onLoad({ filter: /.*/, namespace: 'local-marker' }, () => ({ contents: '' })); } }] });
    ({ researchSqlFixture } = await import(`data:text/javascript;base64,${Buffer.from(fixture.outputFiles[0].text).toString('base64')}`));
  }
  await client.query('insert into auth.users(id) values($1),($2)', [owner, other]);
  await client.query("update public.profiles set status='active' where id in ($1,$2)", [owner, other]);
  for (const row of [...oldRows.filter(r => r.model_id.startsWith('finance-')), ...versions]) {
    await denied(`Immutable version digest: ${row.model_id}/${row.version}`, () => client.query("update public.model_versions set engine_artifact_digest=$1 where id=$2", [hash, row.id]), /immutable/);
  }
  for (const row of versions) {
    const skillId = row.definition_manifest.skillId;
    // SQL binding fixture only, not a valid application artifact or financial calculation.
    const manifest = row.model_id.startsWith('finance-lab-v2-') ? { financeLabCalculation: { schemaVersion: 'finance-lab-calculation/2.0.0', memberId: owner, skillId, modelId: row.model_id, version: '2.0.0', kernelDigest: row.engine_artifact_digest, inputHash: hash, outputHash: hash, runtime: 'vercel-nodejs', verificationStatus: 'candidate', mode: 'sample' } } : { financeLabResearch: { schema: 'finance-lab-research-retention/v2', releaseDigest: row.engine_artifact_digest, artifact: { schema: 'finance-research-artifact/v2', ownerId: owner, skillId, version: '2.0.0', result: { skillId, mode: 'sample', status: 'needs-human-review' } } } };
    const args = researchSqlFixture && row.model_id.startsWith('finance-lab-research-') ? Object.fromEntries(Object.entries(await researchSqlFixture(skillId, owner)).map(([key, value]) => [`p_${key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)}`, value])) : rpcArgs(row, manifest);
    await role('service_role');
    await denied(`Missing namespace rejected: ${skillId}`, () => record({ ...args, p_runtime_manifest: {} }), /metadata|binding|identity/i);
    const runId = await record(args);
    assert.equal(await record(args), runId); passed(`Service RPC/idempotency: ${skillId}`);
    await denied(`Idempotency conflicts rejected: ${skillId}`, () => record({ ...args, p_request_hash: `sha256:${'3'.repeat(64)}` }), /IDEMPOTENCY_CONFLICT/);
    await denied(`Wrong skill rejected: ${skillId}`, () => record({ ...args, p_idempotency_key: `local:${randomUUID()}`, p_skill_id: 'wrong.skill' }), /metadata|binding|identity/i);
    for (const change of ['owner', 'digest']) {
      const altered = structuredClone(args.p_runtime_manifest);
      if (altered.financeLabCalculation) altered.financeLabCalculation[change === 'owner' ? 'memberId' : 'kernelDigest'] = change === 'owner' ? other : hash;
      else if (change === 'owner') altered.financeLabResearch.artifact.ownerId = other;
      else altered.financeLabResearch.releaseDigest = hash;
      await denied(`Wrong ${change} binding rejected: ${skillId}`, () => record({ ...args, p_idempotency_key: `local:${randomUUID()}`, p_runtime_manifest: altered }), /metadata|binding|identity/i);
    }
    const eventId = randomUUID();
    await client.query("insert into public.trial_run_events(id,run_id,user_id,kind,payload) values($1,$2,$3,'feedback',$4)", [eventId, runId, owner, { kind: 'feedback', note: 'Synthetic SQL rehearsal' }]);
    await denied(`Service event updates rejected: ${skillId}`, () => client.query('update public.trial_run_events set payload=$1 where id=$2', [{ kind: 'feedback' }, eventId]), /permission denied/);
    await role('authenticated');
    assert.equal((await client.query('select id from public.model_runs where id=$1', [runId])).rows.length, 1); passed(`Owner reads: ${skillId}`);
    assert.equal((await client.query('select id from public.trial_run_events where id=$1', [eventId])).rows.length, 1); passed(`Owner event reads: ${skillId}`);
    assert.equal((await client.query('select * from public.list_own_model_runs(p_model_id=>$1)', [row.model_id])).rows.length, 1); passed(`Owner history RPC: ${skillId}`);
    await denied(`Authenticated RPC rejected: ${skillId}`, () => record(args), /permission denied|requires service_role/);
    await denied(`Authenticated writes rejected: ${skillId}`, () => client.query("update public.model_runs set status='failed' where id=$1", [runId]), /permission denied/);
    await role('authenticated', other);
    assert.equal((await client.query('select id from public.model_runs where id=$1', [runId])).rows.length, 0); passed(`Cross-owner hidden: ${skillId}`);
    assert.equal((await client.query('select id from public.trial_run_events where id=$1', [eventId])).rows.length, 0); passed(`Cross-owner events hidden: ${skillId}`);
    assert.equal((await client.query('select * from public.list_own_model_runs(p_model_id=>$1)', [row.model_id])).rows.length, 0); passed(`Cross-owner history hidden: ${skillId}`);
    await role('anon', '');
    assert.equal((await client.query('select id from public.model_runs where id=$1', [runId])).rows.length, 0); passed(`Anonymous hidden: ${skillId}`);
    await denied(`Anonymous RPC rejected: ${skillId}`, () => record(args), /permission denied|requires service_role/);
    await denied(`Anonymous events rejected: ${skillId}`, () => client.query('select * from public.trial_run_events where id=$1', [eventId]), /permission denied/);
    await role('postgres');
    await denied(`Saved output immutable: ${skillId}`, () => client.query('update public.model_runs set output_hash=$1 where id=$2', [`sha256:${'2'.repeat(64)}`, runId]), /immutable/);
  }
  receipt.status = 'passed';
} catch (error) {
  receipt.status = 'failed'; receipt.error = error.message; process.exitCode = 1;
} finally {
  if (client) await client.end().catch(() => {});
  if (existsSync(join(data, 'postmaster.pid'))) {
    try { command('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']); receipt.stopped = true; }
    catch (error) { receipt.stopError = error.message; process.exitCode = 1; }
  } else receipt.stopped = true;
  // Keep only task-owned local evidence/data for inspection; never remove other databases.
  writeFileSync(join(directory, 'receipt.json'), JSON.stringify(receipt, null, 2));
  console.log(JSON.stringify({ proof: receipt.proof, status: receipt.status, version, directory, omitted: receipt.omitted, appliedMigrations: receipt.applied.length, passedAssertions: receipt.assertions.length, error: receipt.error, stopped: receipt.stopped, receipt: join(directory, 'receipt.json') }, null, 2));
}
