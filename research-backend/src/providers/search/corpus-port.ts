// RM-2 Task 2（plan §6 Step 3）：研究沉淀库检索端口（corpus-search port）。
// 只有查询与健康契约，不允许出现任何 SQLite / FTS5 实现细节；
// SQLite 与 PostgreSQL 实现分别在 ./sqlite-corpus.ts 与 ./postgres-corpus.ts；
// 业务代码（index.ts / router 注线）只面向本端口。
import type { SearchResult } from "../types";

export interface CorpusSearch {
  /**
   * 全文检索。契约（由 corpus-parity.test.ts 金样钉死）：
   * - 空白切词；全部检索词 <3 字符 → 返回 []（trigram 最小 token 长度）；
   * - 结果按相关度（rank）排序；同分（tie）顺序不是跨 SQLite/FTS5 版本的契约保证，
   *   仅在钉死的驱动版本 + 固定写入顺序下可复现（由金样快照钉住，checker P2 已记录）；
   * - 本地库永不阻断整体检索：任何内部异常 → 返回 []，不抛错。
   */
  search(query: string, maxResults: number): SearchResult[];
  /** 写入检索沉淀，按 url 去重，返回新增条数；从不抛错（失败返回 0）。 */
  ingest(results: SearchResult[], topic: string): number;
  /** 沉淀文档总数（启动日志/观测用）。 */
  count(): number;
  /** 端口健康检查：底层索引可查询才返回；失败让异常向上抛。 */
  health(): { ok: true; backend: "sqlite-fts5" };
}

export interface AsyncCorpusSearch {
  search(query: string, maxResults: number): Promise<SearchResult[]>;
  ingest(results: SearchResult[], topic: string): Promise<number>;
  count(): Promise<number>;
  health(): Promise<{ ok: true; backend: "postgres-pg-trgm" }>;
}

export type CorpusSearchLike = CorpusSearch | AsyncCorpusSearch;
