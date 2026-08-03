#!/usr/bin/env tsx
/** RM-3B independent restore comparison: hosted source vs local restored copy. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import pg from "pg";
import { canonicalJson, sha256Hex } from "../rm2/inventory";
import { summarizePostgres } from "./migrate-sqlite-to-postgres";

const EXPECTED_HOST = "aws-0-ap-southeast-1.pooler.supabase.com";
const EXPECTED_USER = "osbornmodel_runtime.xwawomhbenqjexuqiniv";
const EVIDENCE_PATH = resolve("../docs/evidence/rm3/2026-08-03-postgres-restore-drill.json");

function validateSource(connectionString: string): void {
  const target = new URL(connectionString);
  if (
    target.protocol !== "postgresql:" || target.hostname !== EXPECTED_HOST || target.port !== "6543" ||
    decodeURIComponent(target.username) !== EXPECTED_USER || target.pathname !== "/postgres" ||
    [...target.searchParams].length !== 0
  ) throw new Error("refusing source: expected approved RM-3B runtime transaction pooler");
}

function validateRestored(connectionString: string): void {
  const target = new URL(connectionString);
  if (!['127.0.0.1', 'localhost'].includes(target.hostname) || target.pathname !== "/rm3_restore_drill_20260803") {
    throw new Error("refusing restored target: expected exact local drill database rm3_restore_drill_20260803");
  }
}

async function main(): Promise<void> {
  const sourcePasswordPath = process.env.RM3_RESTORE_SOURCE_PASSWORD_PATH;
  const sourcePassword = sourcePasswordPath ? readFileSync(sourcePasswordPath, "utf8").trim() : "";
  const sourceUrl = process.env.RM3_RESTORE_SOURCE_URL ?? (sourcePassword
    ? `postgresql://${encodeURIComponent(EXPECTED_USER)}:${encodeURIComponent(sourcePassword)}@${EXPECTED_HOST}:6543/postgres`
    : undefined);
  const restoredUrl = process.env.RM3_RESTORE_TARGET_URL;
  const caPath = process.env.RM3_RESTORE_CA_PATH;
  const dumpPath = process.env.RM3_RESTORE_DUMP_PATH;
  if (!sourceUrl || !restoredUrl || !caPath || !dumpPath || !existsSync(dumpPath)) {
    throw new Error("restore source, local target, CA and existing dump path are required");
  }
  validateSource(sourceUrl);
  validateRestored(restoredUrl);
  const sourcePool = new pg.Pool({
    connectionString: sourceUrl, max: 2,
    ssl: { ca: readFileSync(caPath, "utf8"), rejectUnauthorized: true },
  });
  const restoredPool = new pg.Pool({ connectionString: restoredUrl, max: 2 });
  sourcePool.on("error", () => undefined);
  restoredPool.on("error", () => undefined);
  try {
    const [source, restored, sourceSequenceResult, restoredSequenceResult] = await Promise.all([
      summarizePostgres(sourcePool),
      summarizePostgres(restoredPool),
      sourcePool.query<{ last_value: string; is_called: boolean }>(
        "SELECT last_value::text AS last_value,is_called FROM research.corpus_docs_id_seq",
      ),
      restoredPool.query<{ last_value: string; is_called: boolean }>(
        "SELECT last_value::text AS last_value,is_called FROM research.corpus_docs_id_seq",
      ),
    ]);
    const countsMatch = canonicalJson(source.counts) === canonicalJson(restored.counts);
    const digestsMatch = canonicalJson(source.digests) === canonicalJson(restored.digests);
    const sourceSequence = sourceSequenceResult.rows[0];
    const restoredSequence = restoredSequenceResult.rows[0];
    const sequenceMatch = canonicalJson(sourceSequence) === canonicalJson(restoredSequence);
    const report = {
      verdict: countsMatch && digestsMatch && sequenceMatch ? "PASS" : "FAIL",
      generatedAtUtc: new Date().toISOString(),
      method: "pg_dump custom-format data-only backup over TLS; restore into independent local PostgreSQL 17 database",
      source: { projectRef: "xwawomhbenqjexuqiniv", pooler: "Supavisor transaction mode", tls: "CA verified" },
      restored: { database: "rm3_restore_drill_20260803", host: "localhost", independentConnection: true },
      dump: { name: basename(dumpPath), sha256: sha256Hex(readFileSync(dumpPath)) },
      counts: source.counts,
      digests: source.digests,
      countsMatch,
      digestsMatch,
      sequence: { source: sourceSequence, restored: restoredSequence, match: sequenceMatch },
      credentialCaveat: "database role passwords are external secrets and are deliberately not contained in the logical backup",
    };
    writeFileSync(EVIDENCE_PATH, `${canonicalJson(report)}\n`, { mode: 0o644 });
    process.stdout.write(`${canonicalJson({ verdict: report.verdict, counts: report.counts, countsMatch, digestsMatch, sequenceMatch, dumpSha256: report.dump.sha256, evidence: EVIDENCE_PATH })}\n`);
    if (report.verdict !== "PASS") process.exitCode = 1;
  } finally {
    await Promise.all([sourcePool.end(), restoredPool.end()]);
  }
}

void main().catch((error) => {
  const candidate = error as { message?: string };
  console.error((candidate.message ?? String(error)).replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[database-url-redacted]"));
  process.exit(1);
});
