// RM-2 Task 2 characterization tests (plan §6 Step 1) — FTS5 trigram corpus parity.
// A fixed 200-document fixture (English / Simplified Chinese / Traditional Chinese /
// symbols / company names / near-miss terms) is ingested in a deterministic order,
// then a fixed query set runs against the CURRENT FTS5 implementation.
// Result IDs and ordering are recorded in docs/evidence/rm2/corpus-parity.json:
// on first (pre-refactor) run the file is generated; afterwards it is the golden
// snapshot that any refactor of the corpus-search port must reproduce exactly.
import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ResearchStore } from "../src/providers/search/research-store";
import type { SearchResult } from "../src/providers/types";

const EVIDENCE_PATH = resolve(__dirname, "../../docs/evidence/rm2/corpus-parity.json");

interface FixtureDoc extends SearchResult {
  /** rowid the doc will get in corpus_docs (insertion order, 1-based). */
  id: number;
}

/** Deterministic 200-document fixture. No randomness, no clock reads. */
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
const QUERIES: { query: string; maxResults: number }[] = [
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
];

interface ParityEvidence {
  fixtureDocCount: number;
  fixtureSha256: string;
  queries: { query: string; maxResults: number; results: { id: number; url: string }[] }[];
}

function computeParity(): ParityEvidence {
  const docs = buildFixtureDocs();
  const store = new ResearchStore(new Database(":memory:"));
  // Single deterministic ingest: rowids follow insertion order 1..200.
  const added = store.ingest(docs.map(({ id: _id, ...rest }) => rest), "rm2-corpus-parity");
  if (added !== 200 || store.count() !== 200) throw new Error(`expected 200 ingested docs, got added=${added} count=${store.count()}`);
  const urlToId = new Map(docs.map((d) => [d.url, d.id]));
  return {
    fixtureDocCount: docs.length,
    fixtureSha256: createHash("sha256").update(JSON.stringify(docs)).digest("hex"),
    queries: QUERIES.map(({ query, maxResults }) => ({
      query,
      maxResults,
      results: store.search(query, maxResults).map((r) => ({ id: urlToId.get(r.url)!, url: r.url })),
    })),
  };
}

describe("corpus parity: FTS5 trigram golden snapshot", () => {
  it("固定 200 文档 + 固定查询集的结果 ID 与顺序与 docs/evidence/rm2/corpus-parity.json 完全一致", () => {
    const actual = computeParity();
    if (!existsSync(EVIDENCE_PATH)) {
      mkdirSync(dirname(EVIDENCE_PATH), { recursive: true });
      writeFileSync(EVIDENCE_PATH, `${JSON.stringify(actual, null, 2)}\n`);
    }
    const recorded = JSON.parse(readFileSync(EVIDENCE_PATH, "utf8")) as ParityEvidence;
    expect(actual.fixtureDocCount).toBe(200);
    expect(actual.fixtureSha256).toBe(recorded.fixtureSha256);
    expect(actual.queries).toEqual(recorded.queries);
  });

  it("语义抽查：精确词命中、近似词不串扰、繁简不互相污染", () => {
    const parity = computeParity();
    const byQuery = new Map(parity.queries.map((q) => [q.query, q.results]));

    // 简体精确词只命中简体宁德时代文档（id 41–55），不含近似词"宁德时光"（171–180）
    const catlSc = byQuery.get("宁德时代")!;
    expect(catlSc.length).toBeGreaterThan(0);
    for (const r of catlSc) expect(r.id).toBeGreaterThanOrEqual(41), expect(r.id).toBeLessThanOrEqual(55);

    // 繁体精确词只命中繁体文档（81–95）；繁简不互相污染（trigram 无共同码点序列）
    const catlTc = byQuery.get("寧德時代")!;
    expect(catlTc.length).toBeGreaterThan(0);
    for (const r of catlTc) expect(r.id).toBeGreaterThanOrEqual(81), expect(r.id).toBeLessThanOrEqual(95);

    // 近似词自身可检索，且只命中近似词文档
    const nearMiss = byQuery.get("宁德时光")!;
    expect(nearMiss.length).toBeGreaterThan(0);
    for (const r of nearMiss) expect(r.id).toBeGreaterThanOrEqual(171), expect(r.id).toBeLessThanOrEqual(180);

    // "Teslo" 是 "Tesla" 的近似词：只命中 Teslo 博客（181–190），不命中 Tesla 年报
    const teslo = byQuery.get("Teslo")!;
    expect(teslo.length).toBeGreaterThan(0);
    for (const r of teslo) expect(r.id).toBeGreaterThanOrEqual(181), expect(r.id).toBeLessThanOrEqual(190);

    // 短词契约：全部 <3 字符 → []；无匹配 → []
    expect(byQuery.get("A B")).toEqual([]);
    expect(byQuery.get("完全不存在的查询词组合")).toEqual([]);
  });
});
