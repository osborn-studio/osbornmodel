#!/usr/bin/env tsx
/** Independently verify a completed two-hour gate and its pre-migration cleanup. */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { canonicalJson } from "../rm2/inventory";

const PROJECT_REF = "xwawomhbenqjexuqiniv";
const HOST = "aws-0-ap-southeast-1.pooler.supabase.com";
const USER = `osbornmodel_runtime.${PROJECT_REF}`;
const TABLES = ["jobs", "sections", "reports", "fresh_data_runs", "corpus_docs", "job_queue"] as const;
const EVIDENCE_PATH = resolve("../docs/evidence/rm3/2026-08-03-supavisor-2h-sustain.json");
const TWO_HOURS_MS = 2 * 60 * 60 * 1_000;

function safeError(error: unknown): string {
  return ((error as { message?: string }).message ?? String(error))
    .split("\n", 1)[0]!
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[database-url-redacted]");
}

async function main(): Promise<void> {
  const passwordPath = process.env.RM3_SUSTAIN_FINALIZE_PASSWORD_PATH;
  const caPath = process.env.RM3_SUSTAIN_FINALIZE_CA_PATH;
  if (!passwordPath || !caPath) throw new Error("runtime password path and CA path are required");
  const report = JSON.parse(readFileSync(EVIDENCE_PATH, "utf8")) as {
    verdict?: string; targetDurationMs?: number; elapsedMs?: number; duplicates?: number; errors?: unknown[];
    cleanupVerification?: unknown; [key: string]: unknown;
  };
  if (report.verdict !== "PASS" || (report.targetDurationMs ?? 0) < TWO_HOURS_MS ||
      (report.elapsedMs ?? 0) < TWO_HOURS_MS || report.duplicates !== 0 || (report.errors?.length ?? 0) !== 0) {
    throw new Error("sustained evidence does not satisfy the two-hour success contract");
  }
  if (report.cleanupVerification !== undefined) throw new Error("refusing to overwrite existing cleanup verification");
  const password = readFileSync(passwordPath, "utf8").trim();
  if (!password) throw new Error("runtime password file is empty");
  const connectionString = `postgresql://${encodeURIComponent(USER)}:${encodeURIComponent(password)}@${HOST}:6543/postgres`;
  const pool = new pg.Pool({
    connectionString,
    max: 1,
    application_name: "osbornmodel-rm3b-sustain-finalize",
    ssl: { ca: readFileSync(caPath, "utf8"), rejectUnauthorized: true },
  });
  pool.on("error", () => undefined);
  try {
    const counts: Record<string, number> = {};
    for (const table of TABLES) {
      const result = await pool.query<{ count: string }>(`SELECT count(*)::text AS count FROM research.${table}`);
      counts[table] = Number(result.rows[0]?.count ?? -1);
    }
    if (Object.values(counts).some((count) => count !== 0)) throw new Error("research schema is not empty after sustained-gate cleanup");
    report.cleanupVerification = {
      verifiedAtUtc: new Date().toISOString(),
      target: "Supavisor transaction mode (6543)",
      tls: "CA verified; rejectUnauthorized=true",
      allResearchTablesEmpty: true,
      counts,
    };
    writeFileSync(EVIDENCE_PATH, `${canonicalJson(report)}\n`, { mode: 0o644 });
    process.stdout.write(`${canonicalJson({ verdict: "PASS", allResearchTablesEmpty: true, counts, evidence: EVIDENCE_PATH })}\n`);
  } finally {
    await pool.end();
  }
}

void main().catch((error) => {
  console.error(safeError(error));
  process.exit(1);
});
