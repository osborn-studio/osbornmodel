#!/usr/bin/env tsx
/** RM-3B real-corpus search parity gate. No source text or query term is emitted. */
import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import pg from "pg";
import { PostgresCorpusSearch } from "../../src/providers/search/postgres-corpus";
import { canonicalJson, sha256Hex } from "../rm2/inventory";

interface SourceDoc { url: string; title: string; snippet: string; topic: string }
interface ProbeResult { probeId: string; expected: number; sqlite: number | "not-applicable"; postgres: number; match: boolean }

const EXPECTED_HOST = "aws-0-ap-southeast-1.pooler.supabase.com";
const EXPECTED_USER = "osbornmodel_runtime.xwawomhbenqjexuqiniv";
const DEFAULT_OUT = resolve("../docs/evidence/rm3/2026-08-03-real-corpus-parity.json");

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const setDigest = (values: string[]) => digest([...values].sort().join("\n"));
const sameSet = (left: string[], right: string[]) => setDigest(left) === setDigest(right);
const percentile = (values: number[], fraction: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))] ?? 0;
};

function textOf(doc: SourceDoc): string {
  return `${doc.title} ${doc.snippet} ${doc.topic}`.toLowerCase();
}

function characterWindows(value: string, size: number): string[] {
  const characters = [...value];
  const windows: string[] = [];
  for (let index = 0; index + size <= characters.length; index += 1) {
    const candidate = characters.slice(index, index + size).join("");
    if (size === 2 ? /^[一-鿿]{2}$/u.test(candidate) : /^[\p{L}\p{N}]{3}$/u.test(candidate)) windows.push(candidate);
  }
  return windows;
}

function candidates(docs: SourceDoc[], size: number, limit: number): string[] {
  const urlsByToken = new Map<string, Set<string>>();
  for (const doc of docs) {
    const seen = new Set<string>();
    for (const field of [doc.title, doc.snippet, doc.topic]) {
      for (const token of characterWindows(field.toLowerCase().slice(0, 20_000), size)) seen.add(token);
    }
    for (const token of seen) {
      const urls = urlsByToken.get(token) ?? new Set<string>();
      urls.add(doc.url);
      urlsByToken.set(token, urls);
    }
  }
  return [...urlsByToken.entries()]
    .filter(([, urls]) => urls.size >= 1 && urls.size <= 40)
    .map(([token]) => token)
    .sort((left, right) => digest(left).localeCompare(digest(right)))
    .slice(0, limit);
}

function sqliteSearch(db: Database.Database, query: string): string[] {
  const terms = query.split(/\s+/).filter(Boolean);
  if (terms.length === 0 || terms.every((term) => [...term].length < 3)) return [];
  const match = terms.map((term) => `"${term.replaceAll('"', "")}"`).join(" ");
  return (db.prepare(
    `SELECT d.url FROM corpus_fts f JOIN corpus_docs d ON d.id=f.rowid
      WHERE corpus_fts MATCH ? ORDER BY rank LIMIT 50`,
  ).all(match) as { url: string }[]).map((row) => row.url);
}

function expectedSearch(docs: SourceDoc[], query: string): string[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return docs.filter((doc) => terms.every((term) => textOf(doc).includes(term))).map((doc) => doc.url);
}

function validateTarget(connectionString: string): "local-rehearsal" | "supavisor-live" {
  const target = new URL(connectionString);
  if (["127.0.0.1", "localhost"].includes(target.hostname)) return "local-rehearsal";
  if (
    target.protocol === "postgresql:" && target.hostname === EXPECTED_HOST && target.port === "6543" &&
    decodeURIComponent(target.username) === EXPECTED_USER && target.pathname === "/postgres" &&
    [...target.searchParams].length === 0
  ) return "supavisor-live";
  throw new Error("refusing target: expected localhost rehearsal or approved RM-3B runtime transaction pooler");
}

async function main(): Promise<void> {
  const sqlitePath = process.argv[2];
  const passwordPath = process.env.RM3_PARITY_DATABASE_PASSWORD_PATH;
  const password = passwordPath ? readFileSync(passwordPath, "utf8").trim() : "";
  const connectionString = process.env.RM3_PARITY_DATABASE_URL ?? (password
    ? `postgresql://${encodeURIComponent(EXPECTED_USER)}:${encodeURIComponent(password)}@${EXPECTED_HOST}:6543/postgres`
    : undefined);
  if (!sqlitePath || !connectionString) throw new Error("SQLite snapshot and parity database URL or password-file path are required");
  const targetKind = validateTarget(connectionString);
  const sqlite = new Database(sqlitePath, { readonly: true, fileMustExist: true });
  const caPath = process.env.RM3_PARITY_CA_PATH;
  const pool = new pg.Pool({
    connectionString, max: 3,
    ...(caPath ? { ssl: { ca: readFileSync(caPath, "utf8"), rejectUnauthorized: true } } : {}),
  });
  pool.on("error", () => undefined);
  try {
    const docs = sqlite.prepare("SELECT url,title,snippet,topic FROM corpus_docs ORDER BY id").all() as SourceDoc[];
    const targetCount = Number((await pool.query<{ count: string }>("SELECT count(*)::text AS count FROM research.corpus_docs")).rows[0]?.count);
    if (targetCount !== docs.length) throw new Error(`corpus count mismatch: source=${docs.length} target=${targetCount}`);
    const postgres = new PostgresCorpusSearch(pool);
    const trigramTokens = candidates(docs, 3, 24);
    const shortCjkTokens = candidates(docs, 2, 12);
    if (trigramTokens.length < 24 || shortCjkTokens.length < 12) throw new Error("insufficient deterministic real-corpus probes");
    const latencies: number[] = [];
    const trigrams: ProbeResult[] = [];
    for (const [index, token] of trigramTokens.entries()) {
      const expected = expectedSearch(docs, token);
      const sqliteUrls = sqliteSearch(sqlite, token);
      const started = performance.now();
      const postgresUrls = (await postgres.search(token, 50)).map((row) => row.url);
      latencies.push(performance.now() - started);
      trigrams.push({
        probeId: `trigram-${String(index + 1).padStart(2, "0")}`, expected: expected.length, sqlite: sqliteUrls.length,
        postgres: postgresUrls.length, match: sameSet(expected, sqliteUrls) && sameSet(expected, postgresUrls),
      });
    }
    const shortCjk: ProbeResult[] = [];
    for (const [index, token] of shortCjkTokens.entries()) {
      const expected = expectedSearch(docs, token);
      const started = performance.now();
      const postgresUrls = (await postgres.search(token, 50)).map((row) => row.url);
      latencies.push(performance.now() - started);
      shortCjk.push({
        probeId: `short-cjk-${String(index + 1).padStart(2, "0")}`, expected: expected.length, sqlite: "not-applicable",
        postgres: postgresUrls.length, match: sameSet(expected, postgresUrls),
      });
    }

    const explainClient = await pool.connect();
    let plan: unknown;
    try {
      await explainClient.query("BEGIN");
      await explainClient.query("SET LOCAL enable_seqscan=off");
      const explained = await explainClient.query<{ "QUERY PLAN": unknown }>(
        `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
         SELECT id FROM research.corpus_docs WHERE search_text ILIKE $1 ESCAPE '\\'`,
        [`%${trigramTokens[0]}%`],
      );
      plan = explained.rows[0]?.["QUERY PLAN"];
      await explainClient.query("ROLLBACK");
    } finally {
      explainClient.release();
    }
    const planText = JSON.stringify(plan);
    const executionMatch = planText.match(/"Execution Time":\s*([0-9.]+)/);
    const executionMs = executionMatch ? Number(executionMatch[1]) : null;
    const indexUsed = planText.includes("corpus_docs_search_trgm_idx");
    const passed = trigrams.every((probe) => probe.match) && shortCjk.every((probe) => probe.match) && indexUsed;
    const report = {
      verdict: passed ? "PASS" : "FAIL",
      generatedAtUtc: new Date().toISOString(),
      source: { name: basename(sqlitePath), pathDigest: sha256Hex(resolve(sqlitePath)).slice(0, 16), corpusRows: docs.length },
      target: targetKind,
      privacy: "query text, query-derived hashes, URLs, row IDs, and corpus content are omitted",
      trigrams,
      shortCjk,
      index: { used: indexUsed, name: "corpus_docs_search_trgm_idx", serverExecutionMs: executionMs },
      clientLatencyMs: {
        samples: latencies.length, p50: Math.round(percentile(latencies, 0.5)),
        p95: Math.round(percentile(latencies, 0.95)), max: Math.round(Math.max(...latencies)),
      },
    };
    const out = process.env.RM3_PARITY_EVIDENCE_PATH ?? DEFAULT_OUT;
    writeFileSync(out, `${canonicalJson(report)}\n`, { mode: 0o644 });
    process.stdout.write(`${canonicalJson({ verdict: report.verdict, corpusRows: docs.length, trigramProbes: trigrams.length, shortCjkProbes: shortCjk.length, index: report.index, clientLatencyMs: report.clientLatencyMs, evidence: out })}\n`);
    if (!passed) process.exitCode = 1;
  } finally {
    sqlite.close();
    await pool.end();
  }
}

void main().catch((error) => {
  const candidate = error as { message?: string };
  console.error((candidate.message ?? String(error)).replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[database-url-redacted]"));
  process.exit(1);
});
