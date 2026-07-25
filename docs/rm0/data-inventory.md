# RM-0 Data Inventory (2026-07-25, read-only snapshot)

All queries run with `sqlite3 "file:…?mode=ro"` against the **live** database while the daemon was serving. Snapshot time ≈ 2026-07-25 07:45 local.

## Location

- Configured via env key `DB_PATH` (value is a relative path `./data/research.db`; process cwd is the backend dir, set by `backend.sh`).
- Resolved absolute path: `/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend/data/research.db`
- Confirmed via `lsof` on the live pid: main db + `-wal` + `-shm` open by node.

## Files

| File | Size (bytes) |
|---|---|
| `research.db` | 3,555,328 |
| `research.db-wal` | 4,140,632 (WAL larger than main file — long-running process, no recent checkpoint) |
| `research.db-shm` | 32,768 |

Journal mode: WAL (`db.ts` sets `journal_mode = WAL` at open).

## Tables and row counts (live)

| Table | Rows |
|---|---|
| `jobs` | 40 (36 done, 4 failed; 0 queued/running at snapshot) |
| `sections` | 218 |
| `reports` | 36 |
| `corpus_docs` | 200 |
| `corpus_fts` (FTS5 virtual) | 200 |

FTS5 objects: `corpus_fts` (virtual, `content='corpus_docs'`, tokenize=`trigram`) plus shadow tables `corpus_fts_data`, `corpus_fts_idx`, `corpus_fts_docsize`, `corpus_fts_config`, kept in sync by triggers `corpus_docs_ai` / `corpus_docs_ad` / `corpus_docs_au`.

## Schema (`.schema` dump, live)

```sql
CREATE TABLE jobs (
        id TEXT PRIMARY KEY,
        company TEXT NOT NULL,
        notes TEXT,
        status TEXT NOT NULL DEFAULT 'queued',
        stage TEXT,
        progress INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      , task_type TEXT NOT NULL DEFAULT 'diligence', input_json TEXT);
CREATE TABLE sections (
        job_id TEXT NOT NULL,
        idx INTEGER NOT NULL,
        title TEXT NOT NULL,
        draft_md TEXT,
        verify_status TEXT,
        verify_notes TEXT,
        citations_json TEXT NOT NULL DEFAULT '[]',
        PRIMARY KEY (job_id, idx)
      );
CREATE TABLE reports (
        job_id TEXT PRIMARY KEY,
        html TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
CREATE TABLE corpus_docs (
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
CREATE VIRTUAL TABLE corpus_fts USING fts5(
        title, snippet, topic,
        content='corpus_docs', content_rowid='id', tokenize='trigram'
      );
-- + fts5 shadow tables corpus_fts_data / _idx / _docsize / _config
-- + triggers corpus_docs_ai / corpus_docs_ad / corpus_docs_au
```

Note: live schema shows `task_type` / `input_json` as ALTER-added trailing columns (migration-by-ALTER in `db.ts` constructor); fresh databases created by current code inline them.

## Reports and corpus

- **Reports are NOT separate files.** They live entirely in the `reports` table (36 rows, `SUM(LENGTH(html))` = 798,946 bytes ≈ 0.76 MB). There is no reports directory on disk; `research-backend/data/` contains only the three SQLite files.
- **Research corpus is NOT separate files either.** It is `corpus_docs` (200 rows) + FTS index in the same database (`ResearchStore` reuses the same better-sqlite3 handle, `src/index.ts`). Startup banner cross-check: `corpus=194` at the 07:38 start, 200 at snapshot — corpus grows during live searches.
- `sections.draft_md` total: 364,519 bytes.

## Scale assessment (for RM-2 SQLite-bridge vs direct-PG)

Total data is tiny: <8 MB including WAL, largest logical payloads are report HTML blobs (<1 MB total). Nothing here changes the RM-2 calculus on volume grounds; the only schema objects beyond the four plain tables are the FTS5 trigram index + triggers, which do **not** port 1:1 to Postgres (would need pg_trgm/tsvector equivalent) — that is the one migration-relevant surprise.
