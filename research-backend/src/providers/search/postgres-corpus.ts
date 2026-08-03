import type { Pool } from "pg";
import type { SearchOpts, SearchProvider, SearchResult } from "../types";
import { hostnameOf } from "./authoritative";
import type { AsyncCorpusSearch } from "./corpus-port";
import { withPgTransaction } from "../../postgres/client";

interface CorpusRow {
  title: string;
  url: string;
  snippet: string;
  source_type: string | null;
  date: string | null;
}

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (char) => `\\${char}`);

export class PostgresCorpusSearch implements AsyncCorpusSearch {
  private warnedIngestFailure = false;

  constructor(private readonly pool: Pool) {}

  async ingest(results: SearchResult[], topic: string): Promise<number> {
    try {
      const rows = results
        .filter((result) => result.url && result.title)
        .map((result) => ({
          url: result.url,
          title: result.title,
          snippet: result.snippet ?? "",
          topic,
          provider: result.provider ?? null,
          source_type: result.sourceType ?? null,
          date: result.date ?? null,
        }));
      if (rows.length === 0) return 0;
      return await withPgTransaction(this.pool, async (client) => {
        const inserted = await client.query(
          `INSERT INTO research.corpus_docs
           (url,title,snippet,topic,provider,source_type,date)
           SELECT x.url,x.title,x.snippet,x.topic,x.provider,x.source_type,x.date
           FROM jsonb_to_recordset($1::jsonb) AS x(
             url text,title text,snippet text,topic text,provider text,source_type text,date text
           )
           ON CONFLICT (url) DO NOTHING`,
          [JSON.stringify(rows)],
        );
        return inserted.rowCount ?? 0;
      });
    } catch (error) {
      if (!this.warnedIngestFailure) {
        this.warnedIngestFailure = true;
        console.warn("[research-store] PostgreSQL ingest 失败（已忽略，仅告警一次）:", error);
      }
      return 0;
    }
  }

  async search(query: string, maxResults: number): Promise<SearchResult[]> {
    try {
      const terms = query.split(/\s+/).map((term) => term.trim().toLowerCase()).filter(Boolean);
      const usable = terms.filter((term) => term.length >= 3 || (term.length >= 2 && /[一-鿿]/.test(term)));
      if (terms.length === 0 || usable.length === 0) return [];
      const values: unknown[] = usable.map((term) => `%${escapeLike(term)}%`);
      values.push(Math.max(1, Math.min(50, maxResults)));
      const predicates = usable.map((_, index) => `search_text ILIKE $${index + 1} ESCAPE '\\'`);
      const score = usable
        .map((_, index) => `(length(search_text)-length(replace(search_text, trim(both '%' from $${index + 1}), '')))`)
        .join(" + ");
      const result = await this.pool.query<CorpusRow>(
        `SELECT title,url,snippet,source_type,date
         FROM research.corpus_docs
         WHERE ${predicates.join(" AND ")}
         ORDER BY (${score}) DESC, id ASC
         LIMIT $${values.length}`,
        values,
      );
      return result.rows.map((row) => ({
        title: row.title,
        url: row.url,
        snippet: row.snippet,
        sourceType: (row.source_type as SearchResult["sourceType"]) ?? "web",
        date: row.date ?? undefined,
        domain: hostnameOf(row.url),
        provider: "research-store",
      }));
    } catch {
      return [];
    }
  }

  async count(): Promise<number> {
    const result = await this.pool.query<{ count: string | number }>(
      "SELECT count(*) AS count FROM research.corpus_docs",
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async health(): Promise<{ ok: true; backend: "postgres-pg-trgm" }> {
    await this.pool.query("SELECT 1 FROM research.corpus_docs LIMIT 1");
    return { ok: true, backend: "postgres-pg-trgm" };
  }
}

export class PostgresResearchStoreProvider implements SearchProvider {
  readonly name = "research-store";

  constructor(private readonly store: PostgresCorpusSearch) {}

  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    return this.store.search(query, opts?.maxResults ?? 5);
  }
}
