// RM-3 (ADR-RM-006) — FROZEN corpus parity fixture.
//
// This module is the single source of truth for the RM-2 FTS5 corpus parity
// baseline. It was extracted verbatim out of tests/corpus-parity.test.ts so that
// ANY backend implementation (SQLite FTS5, PostgreSQL pg_trgm / tsvector /
// pgroonga, a future service) can be run against the SAME 200 documents and the
// SAME 17 queries and diffed against the SAME frozen expected results.
//
// FREEZE CONTRACT
// ---------------
// Three things are pinned by hard-coded digest and MUST fail loudly on drift:
//   1. FROZEN_FIXTURE_SHA256      — digest of the generated 200-document corpus
//   2. FROZEN_PARITY_FILE_SHA256  — digest of docs/evidence/rm2/corpus-parity.json
//   3. FROZEN_QUERY_SET_SHA256    — digest of the 17-query set
// Changing the generator, the query set, or the evidence file without changing
// the corresponding constant is a hard test failure, not a silent regeneration.
// The evidence file is NEVER written by tests any more: if it is missing, that is
// a failure, because a self-healing golden file is not a golden file.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SearchResult } from "../../src/providers/types";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Canonical location of the frozen expected-results file. */
export const PARITY_EVIDENCE_PATH = resolve(HERE, "../../../docs/evidence/rm2/corpus-parity.json");
/** Canonical location of the portable (language-agnostic) corpus export. */
export const CORPUS_FIXTURE_PATH = resolve(HERE, "../../../docs/evidence/rm2/corpus-fixture.json");

/**
 * Digest of `JSON.stringify(buildFixtureDocs())`.
 * Recorded by RM-2 PR B on 2026-07-26 and reproduced unchanged by RM-3 evidence.
 */
export const FROZEN_FIXTURE_SHA256 = "2e99eb33cb838801175357fa301b386ed8fbc174fc19c13cd391bc4dacca03aa";
/** Digest of the bytes of docs/evidence/rm2/corpus-parity.json (the golden results). */
export const FROZEN_PARITY_FILE_SHA256 = "dad571e474fd63926af59bf1c2cbd40dca1a111b97ccf99652176dce4d06cf93";
/** Digest of `JSON.stringify(PARITY_QUERIES)` — pins the query set itself. */
export const FROZEN_QUERY_SET_SHA256 = "3cca04e807c5e2e4de915eb87614d2118a18d85cb57bc8b34e6021989b93bcae";
/** Digest of the bytes of docs/evidence/rm2/corpus-fixture.json (the portable corpus export). */
export const FROZEN_CORPUS_FIXTURE_FILE_SHA256 = "d3eefb47d7f248a6c1c380c21776cbb631b74dd49bdb1837797afe798a39c680";

export interface FixtureDoc extends SearchResult {
  /** rowid the doc will get in the backing store (insertion order, 1-based). */
  id: number;
}

/** Deterministic 200-document fixture. No randomness, no clock reads, no locale reads. */
export function buildFixtureDocs(): FixtureDoc[] {
  const docs: Omit<FixtureDoc, "id">[] = [];
  const push = (title: string, slug: string, snippet: string) => {
    docs.push({
      title,
      url: `https://fixture.invalid/${docs.length + 1}-${slug}`,
      snippet,
      sourceType: "web",
      date: "2026-01-15",
    });
  };

  // 1–40: English
  for (let i = 1; i <= 20; i++) push(`Tesla Annual Report chapter ${i}`, `tesla-annual-${i}`, `Tesla annual filing summary part ${i} covering vehicle deliveries`);
  for (let i = 1; i <= 10; i++) push(`NVIDIA earnings call transcript Q${i}`, `nvidia-earnings-${i}`, `NVIDIA quarterly earnings and datacenter revenue segment ${i}`);
  for (let i = 1; i <= 10; i++) push(`Global lithium supply outlook ${2016 + i}`, `lithium-outlook-${i}`, `lithium carbonate pricing and battery demand year ${2016 + i}`);

  // 41–80: Simplified Chinese
  for (let i = 1; i <= 15; i++) push(`宁德时代 年度报告 第${i}章`, `catl-sc-${i}`, `宁德时代发布年度报告，动力电池装机量数据第${i}节`);
  for (let i = 1; i <= 15; i++) push(`比亚迪 新能源汽车 销量快报 ${i}月`, `byd-sc-${i}`, `比亚迪新能源汽车${i}月销量与刀片电池产能`);
  for (let i = 1; i <= 10; i++) push(`隆基绿能 光伏组件 出货分析 ${i}`, `longi-sc-${i}`, `隆基绿能光伏硅片与组件出货量分析第${i}期`);

  // 81–120: Traditional Chinese
  for (let i = 1; i <= 15; i++) push(`寧德時代 年度報告 第${i}章`, `catl-tc-${i}`, `寧德時代發布年度報告，動力電池裝機量數據第${i}節`);
  for (let i = 1; i <= 15; i++) push(`台積電 先進製程 月報 ${i}`, `tsmc-tc-${i}`, `台積電先進製程產能與晶圓代工月報第${i}期`);
  for (let i = 1; i <= 10; i++) push(`鴻海精密 電動車 佈局 ${i}`, `honhai-tc-${i}`, `鴻海精密電動車代工佈局與MIH聯盟進展${i}`);

  // 121–140: symbols
  for (let i = 1; i <= 5; i++) push(`S&P 500 index weekly review ${i}`, `spx-${i}`, `S&P 500 index performance and sector rotation week ${i}`);
  for (let i = 1; i <= 5; i++) push(`C++ developer survey ${2021 + i}`, `cpp-${i}`, `C++ toolchain adoption survey edition ${2021 + i}`);
  for (let i = 1; i <= 5; i++) push(`R&D 投入 排行榜 第${i}期`, `rnd-${i}`, `上市公司 R&D 研发投入占比排行榜第${i}期`);
  for (let i = 1; i <= 5; i++) push(`A/B testing playbook v${i}`, `ab-${i}`, `A/B testing experiment design playbook version ${i}`);

  // 141–170: company names (mixed scripts)
  for (let i = 1; i <= 10; i++) push(`CATL battery technology brief ${i}`, `catl-en-${i}`, `CATL cell-to-pack battery technology briefing ${i}`);
  for (let i = 1; i <= 10; i++) push(`贵州茅台 Moutai 渠道调研 ${i}`, `moutai-${i}`, `贵州茅台 Moutai 直营渠道与批价调研第${i}期`);
  for (let i = 1; i <= 10; i++) push(`BYD Company Limited investor note ${i}`, `byd-en-${i}`, `BYD Company Limited overseas expansion investor note ${i}`);

  // 171–200: near-miss terms (must NOT satisfy exact-term queries)
  for (let i = 1; i <= 10; i++) push(`宁德时光 文旅小镇 规划 ${i}`, `nearmiss-sc-${i}`, `宁德时光文旅小镇规划方案第${i}稿（与电池无关）`);
  for (let i = 1; i <= 10; i++) push(`Teslo Motors fan blog post ${i}`, `nearmiss-en-${i}`, `Teslo Motors unofficial fan blog entry number ${i}`);
  for (let i = 1; i <= 10; i++) push(`台積店 連鎖餐飲 展店 ${i}`, `nearmiss-tc-${i}`, `台積店連鎖餐飲展店計畫第${i}期（與晶圓無關）`);

  if (docs.length !== 200) throw new Error(`fixture must have 200 docs, got ${docs.length}`);
  return docs.map((d, i) => ({ ...d, id: i + 1 }));
}

/** Fixed FTS5 trigram query set: exact CJK, Traditional/Simplified split, EN multi-term, symbols, near-miss. */
export const PARITY_QUERIES: readonly { query: string; maxResults: number }[] = Object.freeze([
  { query: "宁德时代", maxResults: 10 },
  { query: "寧德時代", maxResults: 10 },
  { query: "宁德时光", maxResults: 10 },
  { query: "比亚迪 销量", maxResults: 10 },
  { query: "台積電", maxResults: 10 },
  { query: "Tesla annual", maxResults: 10 },
  { query: "Teslo", maxResults: 10 },
  { query: "NVIDIA datacenter", maxResults: 5 },
  { query: "CATL", maxResults: 10 },
  { query: "S&P 500", maxResults: 10 },
  { query: "C++", maxResults: 10 },
  { query: "R&D 投入", maxResults: 10 },
  { query: "Moutai", maxResults: 10 },
  { query: "lithium battery", maxResults: 10 },
  { query: "鴻海精密", maxResults: 5 },
  { query: "A B", maxResults: 10 }, // all terms <3 chars → contract: []
  { query: "完全不存在的查询词组合", maxResults: 10 },
]);

export interface ParityEvidence {
  fixtureDocCount: number;
  fixtureSha256: string;
  queries: { query: string; maxResults: number; results: { id: number; url: string }[] }[];
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Digest of the generated corpus — pinned by FROZEN_FIXTURE_SHA256. */
export function fixtureSha256(docs: FixtureDoc[] = buildFixtureDocs()): string {
  return sha256(JSON.stringify(docs));
}

/** Digest of the query set — pinned by FROZEN_QUERY_SET_SHA256. */
export function querySetSha256(): string {
  return sha256(JSON.stringify(PARITY_QUERIES));
}

/**
 * A backend under test. Any implementation — SQLite FTS5, PostgreSQL pg_trgm,
 * tsvector, pgroonga, a remote service — only has to expose this.
 * `search` returns the hit URLs in backend-ranked order, already truncated to maxResults.
 */
export type CorpusBackendSearch = (query: string, maxResults: number) => { url: string }[];

/** Run the frozen query set against an arbitrary backend and produce a ParityEvidence. */
export function runParity(search: CorpusBackendSearch, docs: FixtureDoc[] = buildFixtureDocs()): ParityEvidence {
  const urlToId = new Map(docs.map((d) => [d.url, d.id]));
  return {
    fixtureDocCount: docs.length,
    fixtureSha256: fixtureSha256(docs),
    queries: PARITY_QUERIES.map(({ query, maxResults }) => ({
      query,
      maxResults,
      results: search(query, maxResults).map((r) => {
        const id = urlToId.get(r.url);
        if (id === undefined) throw new Error(`backend returned a url outside the frozen fixture: ${r.url}`);
        return { id, url: r.url };
      }),
    })),
  };
}

/**
 * Read a frozen evidence file, refusing to proceed unless its bytes hash to `expectedSha`.
 * Exported separately from `loadFrozenParity` so the negative cases (file missing, file
 * tampered) can be tested for real against temporary paths instead of being asserted
 * "by construction".
 *
 * Threat model, stated honestly: this guard stops ACCIDENTAL drift — a regenerated golden
 * file, a stray formatter, a merge that silently rewrites results. It cannot stop a
 * deliberate re-freeze, because an author who edits the evidence file can also edit the
 * constant in this module. That is by design: re-freezing must be possible, and the audit
 * trail for it is the git history of this file, where the constant and the evidence file
 * change together in one reviewable diff.
 */
export function readFrozenFile(path: string, expectedSha: string, label: string): Buffer {
  if (!existsSync(path)) {
    throw new Error(
      `FROZEN FIXTURE MISSING: ${path} does not exist. ` +
        `${label} is a committed golden snapshot and is never regenerated by tests. ` +
        "Restore it from git; do not recreate it.",
    );
  }
  const bytes = readFileSync(path);
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== expectedSha) {
    throw new Error(
      `FROZEN FIXTURE DRIFT: ${label} digest is ${actual}, expected ${expectedSha}. ` +
        "The golden data changed. Either revert the file, or deliberately re-freeze by updating " +
        "the pinned constant in tests/fixtures/corpus-fixture.ts with a recorded reason.",
    );
  }
  return bytes;
}

/**
 * Load the frozen golden results, verifying the file's byte digest.
 * Throws loudly if the file is missing or has drifted — it is NEVER regenerated.
 */
export function loadFrozenParity(): ParityEvidence {
  const bytes = readFrozenFile(
    PARITY_EVIDENCE_PATH,
    FROZEN_PARITY_FILE_SHA256,
    "docs/evidence/rm2/corpus-parity.json",
  );
  return JSON.parse(bytes.toString("utf8")) as ParityEvidence;
}

export interface QueryDivergence {
  query: string;
  maxResults: number;
  expectedIds: number[];
  actualIds: number[];
  countMatch: boolean;
  /** Same set of IDs, order ignored. */
  idSetMatch: boolean;
  /** Same IDs in the same order. */
  orderMatch: boolean;
  missing: number[];
  unexpected: number[];
}

/** Diff any backend's parity run against the frozen baseline. Returns one row per query. */
export function diffParity(actual: ParityEvidence, frozen: ParityEvidence = loadFrozenParity()): QueryDivergence[] {
  const frozenByQuery = new Map(frozen.queries.map((q) => [q.query, q]));
  return actual.queries.map((q) => {
    const expected = frozenByQuery.get(q.query);
    if (!expected) throw new Error(`query not present in frozen baseline: ${q.query}`);
    const expectedIds = expected.results.map((r) => r.id);
    const actualIds = q.results.map((r) => r.id);
    const expectedSet = new Set(expectedIds);
    const actualSet = new Set(actualIds);
    return {
      query: q.query,
      maxResults: q.maxResults,
      expectedIds,
      actualIds,
      countMatch: expectedIds.length === actualIds.length,
      idSetMatch: expectedIds.length === actualIds.length && expectedIds.every((id) => actualSet.has(id)),
      orderMatch: JSON.stringify(expectedIds) === JSON.stringify(actualIds),
      missing: expectedIds.filter((id) => !actualSet.has(id)),
      unexpected: actualIds.filter((id) => !expectedSet.has(id)),
    };
  });
}

/** Compact human summary used by both the test suite and the RM-3 PostgreSQL evidence harness. */
export function summarizeDivergences(rows: QueryDivergence[]): {
  total: number;
  exact: number;
  idSetOnly: number;
  divergent: number;
} {
  return {
    total: rows.length,
    exact: rows.filter((r) => r.orderMatch).length,
    idSetOnly: rows.filter((r) => !r.orderMatch && r.idSetMatch).length,
    divergent: rows.filter((r) => !r.idSetMatch).length,
  };
}
