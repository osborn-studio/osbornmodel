// RM-2 Task 2（plan §6 Step 3）：CorpusSearch 端口的 SQLite FTS5 实现。
// 本地研究沉淀库（研究沉淀库 / LightRAG-style local research store）：
// 将历史搜索结果持久化进 SQLite FTS5（trigram 分词，支持 CJK 子串匹配），
// 作为搜索路由链的"最后一道兜底"——只在实时源全部落空时才被查询，绝不抢占实时结果。
// 本文件是消费底层 SQLite 句柄的三处之一（另两处：storage/sqlite.ts 是唯一的
// 值导入方与句柄来源，queue/sqlite-queue.ts 是 RM-3A 的持久化队列）。
import type Database from "better-sqlite3";
import type { SqliteJobStorage } from "../../storage/sqlite";
import type { SearchOpts, SearchProvider, SearchResult } from "../types";
import { hostnameOf } from "./authoritative";
import type { CorpusSearch, CorpusSearchLike } from "./corpus-port";

interface CorpusDocRow {
  id: number;
  url: string;
  title: string;
  snippet: string;
  topic: string;
  provider: string | null;
  source_type: string | null;
  date: string | null;
  created_at: string;
}

let warnedIngestFailure = false;

export class SqliteCorpusSearch implements CorpusSearch {
  private d: Database.Database;

  constructor(db: Database.Database) {
    this.d = db;
    // 建表（幂等）：corpus_docs 主表 + corpus_fts(content-table 模式, tokenize='trigram') + 同步触发器
    this.d.exec(`
      CREATE TABLE IF NOT EXISTS corpus_docs (
        id INTEGER PRIMARY KEY,
        url TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        snippet TEXT NOT NULL,
        topic TEXT NOT NULL,
        provider TEXT,
        source_type TEXT,
        date TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS corpus_fts USING fts5(
        title, snippet, topic,
        content='corpus_docs', content_rowid='id', tokenize='trigram'
      );
      CREATE TRIGGER IF NOT EXISTS corpus_docs_ai AFTER INSERT ON corpus_docs BEGIN
        INSERT INTO corpus_fts(rowid, title, snippet, topic) VALUES (new.id, new.title, new.snippet, new.topic);
      END;
      CREATE TRIGGER IF NOT EXISTS corpus_docs_ad AFTER DELETE ON corpus_docs BEGIN
        INSERT INTO corpus_fts(corpus_fts, rowid, title, snippet, topic) VALUES ('delete', old.id, old.title, old.snippet, old.topic);
      END;
      CREATE TRIGGER IF NOT EXISTS corpus_docs_au AFTER UPDATE ON corpus_docs BEGIN
        INSERT INTO corpus_fts(corpus_fts, rowid, title, snippet, topic) VALUES ('delete', old.id, old.title, old.snippet, old.topic);
        INSERT INTO corpus_fts(rowid, title, snippet, topic) VALUES (new.id, new.title, new.snippet, new.topic);
      END;
    `);
  }

  /** 去重按 url（INSERT OR IGNORE），返回新增数；从不抛错。 */
  ingest(results: SearchResult[], topic: string): number {
    try {
      const stmt = this.d.prepare(
        `INSERT OR IGNORE INTO corpus_docs (url, title, snippet, topic, provider, source_type, date)
         VALUES (@url, @title, @snippet, @topic, @provider, @source_type, @date)`,
      );
      let added = 0;
      const tx = this.d.transaction((rows: SearchResult[]) => {
        for (const res of rows) {
          if (!res.url || !res.title) continue;
          const info = stmt.run({
            url: res.url,
            title: res.title,
            snippet: res.snippet ?? "",
            topic,
            provider: res.provider ?? null,
            source_type: res.sourceType ?? null,
            date: res.date ?? null,
          });
          if (info.changes > 0) added += 1;
        }
      });
      tx(results);
      return added;
    } catch (err) {
      if (!warnedIngestFailure) {
        warnedIngestFailure = true;
        console.warn("[research-store] ingest 失败（已忽略，仅告警一次）:", err);
      }
      return 0;
    }
  }

  /** FTS5 MATCH 检索，按 rank 排序，映射回 SearchResult；本地库永不阻断，任何异常返回 []。 */
  search(query: string, maxResults: number): SearchResult[] {
    try {
      const terms = query.split(/\s+/).filter(Boolean);
      if (terms.length === 0) return [];
      // trigram 分词器要求 token ≥3 字符；若所有词都过短，直接返回空以避免 FTS5 报错
      if (terms.every((t) => t.length < 3)) return [];
      const matchQuery = terms.map((t) => `"${t.replace(/"/g, "")}"`).join(" ");
      const rows = this.d
        .prepare(
          `SELECT d.* FROM corpus_fts f
           JOIN corpus_docs d ON d.id = f.rowid
           WHERE corpus_fts MATCH ?
           ORDER BY rank
           LIMIT ?`,
        )
        .all(matchQuery, maxResults) as CorpusDocRow[];
      return rows.map((row) => ({
        title: row.title,
        url: row.url,
        snippet: row.snippet,
        sourceType: (row.source_type as SearchResult["sourceType"]) ?? "web",
        date: row.date ?? undefined,
        domain: hostnameOf(row.url),
        provider: "research-store",
      }));
    } catch {
      // FTS5 语法错误或任何其他异常：本地库永不阻断整体检索
      return [];
    }
  }

  count(): number {
    const row = this.d.prepare("SELECT COUNT(*) AS c FROM corpus_docs").get() as { c: number };
    return row.c;
  }

  /** 端口健康检查：FTS 主表可查询才返回；失败让异常向上抛。 */
  health(): { ok: true; backend: "sqlite-fts5" } {
    this.count();
    return { ok: true, backend: "sqlite-fts5" };
  }
}

/**
 * 组合根（index.ts）专用工厂：复用 JobStorage 的同一 SQLite 连接建 corpus 索引，
 * 避免同一数据库文件被打开两次（单写者约束）。raw 句柄的消费只发生在本文件内。
 */
export function createSqliteCorpus(storage: SqliteJobStorage): SqliteCorpusSearch {
  return new SqliteCorpusSearch(storage.raw);
}

export class ResearchStoreProvider implements SearchProvider {
  name = "research-store";

  constructor(private store: CorpusSearchLike) {}

  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    return await this.store.search(query, opts?.maxResults ?? 5);
  }
}
