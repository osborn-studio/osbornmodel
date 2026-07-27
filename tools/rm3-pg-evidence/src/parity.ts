#!/usr/bin/env tsx
/**
 * ADR-RM-006 · DELIVERABLE 2 — PostgreSQL FTS parity against the frozen RM-2 FTS5 baseline.
 *
 * Loads the frozen 200-document corpus (research-backend/tests/fixtures/corpus-fixture.ts,
 * exported to docs/evidence/rm2/corpus-fixture.json) into a LOCAL PostgreSQL container
 * pinned by image digest, then runs the frozen 17-query set through several PostgreSQL
 * full-text strategies and diffs IDs / ordering / counts against docs/evidence/rm2/corpus-parity.json.
 *
 * This script NEVER touches production. It requires PGURL to point at localhost.
 *
 * Strategies:
 *   trgm_ilike       — per-column ILIKE '%term%' AND-ed across terms, ORDER BY id.
 *                      This is the semantic analogue of FTS5's trigram tokenizer, which
 *                      turns a phrase query into a substring match. GIN gin_trgm_ops is
 *                      created so we can also measure whether the index is usable.
 *   trgm_similarity  — pg_trgm `%` similarity operator, ORDER BY similarity DESC.
 *   tsv_simple       — to_tsvector('simple', …) @@ plainto_tsquery('simple', …).
 *   tsv_english      — to_tsvector('english', …) @@ plainto_tsquery('english', …).
 *   pgroonga         — PGroonga index (only when the pgroonga extension is present).
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  diffParity,
  loadFrozenParity,
  runParity,
  summarizeDivergences,
  PARITY_QUERIES,
  type CorpusBackendSearch,
  type QueryDivergence,
} from "../../../research-backend/tests/fixtures/corpus-fixture";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../../..");
const OUT = resolve(REPO, process.env.PARITY_OUT ?? "docs/evidence/rm3/pg-fts-parity.json");

const PGURL = process.env.PGURL ?? "postgres://postgres:rm3evidence@127.0.0.1:55432/rm3";
if (!/@(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(PGURL)) {
  throw new Error(`refusing to run against a non-local database: ${PGURL.replace(/:[^:@]*@/, ":***@")}`);
}

interface FixtureFile {
  fixtureSha256: string;
  querySetSha256: string;
  docCount: number;
  docs: { id: number; url: string; title: string; snippet: string }[];
}

/** Same term rule as SqliteCorpusSearch.search(): whitespace split; all terms <3 chars → []. */
function splitTerms(query: string): string[] | null {
  const terms = query.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return null;
  if (terms.every((t) => t.length < 3)) return null;
  return terms;
}

type Strategy = {
  name: string;
  available: boolean;
  note: string;
  sql: (terms: string[], maxResults: number) => { text: string; values: unknown[] };
};

function buildStrategies(hasPgroonga: boolean): Strategy[] {
  return [
    {
      name: "trgm_ilike",
      available: true,
      note: "per-column ILIKE '%term%' AND-ed across terms, ORDER BY id (insertion order)",
      sql: (terms, n) => {
        const where = terms
          .map((_t, i) => `(title ILIKE $${i + 1} OR snippet ILIKE $${i + 1} OR topic ILIKE $${i + 1})`)
          .join(" AND ");
        return {
          text: `SELECT id, url FROM corpus_docs WHERE ${where} ORDER BY id LIMIT $${terms.length + 1}`,
          values: [...terms.map((t) => `%${t}%`), n],
        };
      },
    },
    {
      name: "trgm_similarity",
      available: true,
      note: "pg_trgm `%` similarity operator AND-ed across terms, ORDER BY similarity(haystack, full query) DESC, id",
      sql: (terms, n) => {
        const hay = "(title || ' ' || snippet || ' ' || topic)";
        const where = terms.map((_t, i) => `${hay} % $${i + 1}`).join(" AND ");
        return {
          text: `SELECT id, url FROM corpus_docs WHERE ${where}
                 ORDER BY similarity(${hay}, $${terms.length + 1}) DESC, id
                 LIMIT $${terms.length + 2}`,
          values: [...terms, terms.join(" "), n],
        };
      },
    },
    {
      name: "trgm_word_similarity",
      available: true,
      note:
        "pg_trgm `<%` word_similarity operator (the correct pg_trgm operator for 'short term inside a long document'), " +
        "AND-ed across terms, ORDER BY word_similarity DESC, id",
      sql: (terms, n) => {
        const hay = "(title || ' ' || snippet || ' ' || topic)";
        const where = terms.map((_t, i) => `$${i + 1} <% ${hay}`).join(" AND ");
        return {
          text: `SELECT id, url FROM corpus_docs WHERE ${where}
                 ORDER BY word_similarity($${terms.length + 1}, ${hay}) DESC, id
                 LIMIT $${terms.length + 2}`,
          values: [...terms, terms.join(" "), n],
        };
      },
    },
    {
      name: "tsv_simple",
      available: true,
      note: "to_tsvector('simple', title||snippet||topic) @@ plainto_tsquery('simple', term), AND-ed; ORDER BY ts_rank DESC, id",
      sql: (terms, n) => {
        const tsv = "to_tsvector('simple', title || ' ' || snippet || ' ' || topic)";
        const where = terms.map((_t, i) => `${tsv} @@ plainto_tsquery('simple', $${i + 1})`).join(" AND ");
        return {
          text: `SELECT id, url FROM corpus_docs WHERE ${where}
                 ORDER BY ts_rank(${tsv}, plainto_tsquery('simple', $${terms.length + 1})) DESC, id
                 LIMIT $${terms.length + 2}`,
          values: [...terms, terms.join(" "), n],
        };
      },
    },
    {
      name: "tsv_english",
      available: true,
      note: "same as tsv_simple but with the 'english' text search configuration (stemming + stopwords)",
      sql: (terms, n) => {
        const tsv = "to_tsvector('english', title || ' ' || snippet || ' ' || topic)";
        const where = terms.map((_t, i) => `${tsv} @@ plainto_tsquery('english', $${i + 1})`).join(" AND ");
        return {
          text: `SELECT id, url FROM corpus_docs WHERE ${where}
                 ORDER BY ts_rank(${tsv}, plainto_tsquery('english', $${terms.length + 1})) DESC, id
                 LIMIT $${terms.length + 2}`,
          values: [...terms, terms.join(" "), n],
        };
      },
    },
    {
      name: "pgroonga",
      available: hasPgroonga,
      note: "PGroonga &@~ / &@ query against title||snippet||topic; ORDER BY pgroonga_score DESC, id",
      sql: (terms, n) => {
        const hay = "(title || ' ' || snippet || ' ' || topic)";
        const where = terms.map((_t, i) => `${hay} &@ $${i + 1}`).join(" AND ");
        return {
          text: `SELECT id, url FROM corpus_docs WHERE ${where} ORDER BY id LIMIT $${terms.length + 1}`,
          values: [...terms, n],
        };
      },
    },
  ];
}

async function main() {
  const fixture = JSON.parse(
    readFileSync(resolve(REPO, "docs/evidence/rm2/corpus-fixture.json"), "utf8"),
  ) as FixtureFile;
  if (fixture.docCount !== 200) throw new Error(`fixture drift: docCount=${fixture.docCount}`);

  const client = new pg.Client({ connectionString: PGURL });
  await client.connect();

  const { rows: verRows } = await client.query<{ version: string }>("select version()");
  const serverVersion = verRows[0].version;

  // Extensions
  await client.query("CREATE EXTENSION IF NOT EXISTS pg_trgm");
  const { rows: extRows } = await client.query<{ extname: string; extversion: string }>(
    "select extname, extversion from pg_extension order by extname",
  );
  let hasPgroonga = false;
  try {
    await client.query("CREATE EXTENSION IF NOT EXISTS pgroonga");
    hasPgroonga = true;
  } catch {
    hasPgroonga = false;
  }

  // Load the frozen corpus in insertion order so PG ids == fixture ids.
  await client.query("DROP TABLE IF EXISTS corpus_docs");
  await client.query(`CREATE TABLE corpus_docs (
      id integer PRIMARY KEY,
      url text NOT NULL UNIQUE,
      title text NOT NULL,
      snippet text NOT NULL,
      topic text NOT NULL
  )`);
  for (const d of fixture.docs) {
    await client.query("INSERT INTO corpus_docs (id, url, title, snippet, topic) VALUES ($1,$2,$3,$4,$5)", [
      d.id,
      d.url,
      d.title,
      d.snippet,
      "rm2-corpus-parity",
    ]);
  }
  await client.query(`CREATE INDEX corpus_trgm_title ON corpus_docs USING gin (title gin_trgm_ops)`);
  await client.query(`CREATE INDEX corpus_trgm_snippet ON corpus_docs USING gin (snippet gin_trgm_ops)`);
  if (hasPgroonga) {
    await client.query(
      `CREATE INDEX corpus_pgroonga ON corpus_docs USING pgroonga ((title || ' ' || snippet || ' ' || topic))`,
    );
  }
  await client.query("ANALYZE corpus_docs");

  const frozen = loadFrozenParity();
  const strategies = buildStrategies(hasPgroonga);
  const report: Record<string, unknown> = {
    generatedAtUtc: new Date().toISOString(),
    disclaimer:
      "Local container only. No production database was contacted. Every row below is a measured query result, not an inference.",
    serverVersion,
    postgresImage: process.env.PG_IMAGE_DIGEST ?? "(set PG_IMAGE_DIGEST to record)",
    extensions: extRows,
    pgroongaAvailable: hasPgroonga,
    fixtureSha256: fixture.fixtureSha256,
    querySetSha256: fixture.querySetSha256,
    frozenBaseline: "docs/evidence/rm2/corpus-parity.json",
    strategies: [] as unknown[],
  };

  for (const s of strategies) {
    if (!s.available) {
      (report.strategies as unknown[]).push({
        name: s.name,
        note: s.note,
        available: false,
        reason: "extension not installed in this image",
      });
      console.log(`\n### ${s.name}: NOT AVAILABLE (extension absent)`);
      continue;
    }
    // Collect results synchronously-shaped for the harness by pre-running every query.
    const cache = new Map<string, { url: string }[]>();
    let errored: string | null = null;
    for (const { query, maxResults } of PARITY_QUERIES) {
      const terms = splitTerms(query);
      if (!terms) {
        cache.set(query, []);
        continue;
      }
      const { text, values } = s.sql(terms, maxResults);
      try {
        const { rows } = await client.query<{ id: number; url: string }>(text, values);
        cache.set(query, rows.map((r) => ({ url: r.url })));
      } catch (err) {
        // Match the SQLite contract: the local corpus never blocks the search chain.
        cache.set(query, []);
        errored = errored ?? String((err as Error).message).split("\n")[0];
      }
    }
    const backend: CorpusBackendSearch = (q) => cache.get(q) ?? [];
    const rows: QueryDivergence[] = diffParity(runParity(backend), frozen);
    const summary = summarizeDivergences(rows);
    (report.strategies as unknown[]).push({
      name: s.name,
      note: s.note,
      available: true,
      firstError: errored,
      summary,
      queries: rows.map((r) => ({
        query: r.query,
        maxResults: r.maxResults,
        expectedIds: r.expectedIds,
        actualIds: r.actualIds,
        countMatch: r.countMatch,
        idSetMatch: r.idSetMatch,
        orderMatch: r.orderMatch,
        missing: r.missing,
        unexpected: r.unexpected,
      })),
    });
    console.log(`\n### ${s.name}  exact=${summary.exact}/17  idSetOnly=${summary.idSetOnly}  divergent=${summary.divergent}`);
    for (const r of rows) {
      const verdict = r.orderMatch ? "EXACT" : r.idSetMatch ? "ORDER-ONLY" : "DIVERGENT";
      if (verdict !== "EXACT") {
        console.log(
          `  ${verdict.padEnd(10)} ${r.query}  expected=[${r.expectedIds}] actual=[${r.actualIds}] missing=[${r.missing}] unexpected=[${r.unexpected}]`,
        );
      }
    }
  }

  // Does the pg_trgm GIN index actually serve a CJK substring query?
  const explain: Record<string, string> = {};
  for (const probe of ["宁德时代", "Tesla"]) {
    const { rows } = await client.query<{ "QUERY PLAN": string }>(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT id FROM corpus_docs WHERE title ILIKE $1`,
      [`%${probe}%`],
    );
    explain[probe] = rows.map((r) => r["QUERY PLAN"]).join("\n");
  }
  // Force index consideration by disabling seqscan, to show whether the index is even applicable.
  await client.query("SET enable_seqscan = off");
  for (const probe of ["宁德时代", "Tesla"]) {
    const { rows } = await client.query<{ "QUERY PLAN": string }>(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT id FROM corpus_docs WHERE title ILIKE $1`,
      [`%${probe}%`],
    );
    explain[`${probe} (enable_seqscan=off)`] = rows.map((r) => r["QUERY PLAN"]).join("\n");
  }
  await client.query("SET enable_seqscan = on");
  const { rows: trgmRows } = await client.query<{ t: string[] }>("select show_trgm($1) as t", ["宁德时代"]);
  const { rows: trgmEn } = await client.query<{ t: string[] }>("select show_trgm($1) as t", ["Tesla"]);
  report.indexProbe = {
    explain,
    showTrgmCjk: trgmRows[0].t,
    showTrgmEnglish: trgmEn[0].t,
  };

  // ---------------------------------------------------------------------------
  // CJK SUBSTRING DIAGNOSTIC (beyond the frozen 17).
  //
  // The frozen fixture happens to put most CJK company names at a whitespace
  // boundary, which flatters tsvector: PostgreSQL's default parser emits one token
  // per unbroken CJK run, so a whitespace-delimited name tokenises exactly.
  // Real research snippets are unsegmented. These probes search for terms that sit
  // INSIDE an unbroken CJK run — the case that actually decides whether tsvector is
  // a viable FTS5-trigram replacement.
  // ---------------------------------------------------------------------------
  const cjkProbes = [
    { term: "销量", why: "inside 比亚迪新能源汽车N月销量与刀片电池产能 (snippet, unsegmented)" },
    { term: "动力电池", why: "inside 宁德时代发布年度报告，动力电池装机量数据第N节" },
    { term: "装机量", why: "inside the same unsegmented snippet run" },
    { term: "先進製程", why: "Traditional Chinese, whitespace-delimited in title" },
    { term: "晶圓代工", why: "inside 台積電先進製程產能與晶圓代工月報第N期" },
    { term: "光伏组件", why: "whitespace-delimited in title, unsegmented in snippet" },
  ];
  const cjkDiagnostic: unknown[] = [];
  for (const { term, why } of cjkProbes) {
    const ilike = await client.query<{ c: string }>(
      "SELECT count(*)::text AS c FROM corpus_docs WHERE title ILIKE $1 OR snippet ILIKE $1",
      [`%${term}%`],
    );
    const tsvSimple = await client.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM corpus_docs
       WHERE to_tsvector('simple', title || ' ' || snippet) @@ plainto_tsquery('simple', $1)`,
      [term],
    );
    const wordSim = await client.query<{ c: string }>(
      "SELECT count(*)::text AS c FROM corpus_docs WHERE $1 <% (title || ' ' || snippet)",
      [term],
    );
    let pgroongaCount: number | null = null;
    if (hasPgroonga) {
      const r = await client.query<{ c: string }>(
        "SELECT count(*)::text AS c FROM corpus_docs WHERE (title || ' ' || snippet) &@ $1",
        [term],
      );
      pgroongaCount = Number(r.rows[0].c);
    }
    cjkDiagnostic.push({
      term,
      why,
      substringTruth_ilike: Number(ilike.rows[0].c),
      tsvector_simple: Number(tsvSimple.rows[0].c),
      trgm_word_similarity: Number(wordSim.rows[0].c),
      pgroonga: pgroongaCount,
    });
  }
  report.cjkSubstringDiagnostic = {
    explanation:
      "substringTruth_ilike is the ground truth (what FTS5's trigram tokenizer would find). " +
      "A tsvector_simple count below it is a MISS caused by PostgreSQL's default parser emitting " +
      "one token per unbroken CJK run instead of indexing substrings.",
    probes: cjkDiagnostic,
  };
  const { rows: tokenSample } = await client.query<{ id: number; tsv: string }>(
    "SELECT id, to_tsvector('simple', snippet)::text AS tsv FROM corpus_docs WHERE id IN (41, 56, 96) ORDER BY id",
  );
  report.tsvectorTokenSample = tokenSample;

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nwrote ${OUT}`);
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
