// RM-2 synthetic fixture database builder (tests + evidence generation only).
// Contains ONLY invented data. Marker strings below exist so tests can prove
// that inventory/backup evidence never leaks row contents, report HTML,
// corpus text, credentials, or absolute private paths.
import { Db } from "../../src/db";
import { ResearchStore } from "../../src/providers/search/research-store";

/** Marker strings that must NEVER appear in any committed evidence output. */
export const LEAK_MARKERS = {
  notes: "RM2-FIXTURE-NOTES-MARKER-must-not-leak",
  sectionBody: "RM2-FIXTURE-SECTION-BODY-MARKER-must-not-leak",
  reportHtml: "RM2-FIXTURE-REPORT-HTML-MARKER-must-not-leak",
  corpusText: "RM2-FIXTURE-CORPUS-TEXT-MARKER-must-not-leak",
  fakeCredential: "sk-rm2-FAKE-0000000000000000-not-a-real-key",
} as const;

export interface FixtureCounts {
  jobs: number;
  sections: number;
  reports: number;
  corpus_docs: number;
}

/**
 * Create a synthetic research.db-shaped SQLite database at `path`.
 * Returns the open Db handle (caller decides when to close) and row counts.
 */
export function createFixtureDb(path: string): { db: Db; counts: FixtureCounts; jobId: string } {
  const db = new Db(path);
  const job = db.createJob("Synthetic Fixture Co 合成样本公司", LEAK_MARKERS.notes);
  const job2 = db.createResearchJob(
    "research",
    "Second Synthetic 样本二",
    JSON.stringify({ prompt: LEAK_MARKERS.notes, credential: LEAK_MARKERS.fakeCredential }),
  );
  db.saveSection({
    job_id: job.id,
    idx: 0,
    title: "Synthetic section",
    draft_md: `# heading\n${LEAK_MARKERS.sectionBody}`,
    verify_status: "ok",
    verify_notes: null,
    citations_json: "[]",
  });
  db.saveReport(job.id, `<html><body>${LEAK_MARKERS.reportHtml}</body></html>`);
  db.updateJob(job2.id, { status: "done", progress: 100 });

  // corpus_docs + corpus_fts + triggers come from ResearchStore DDL.
  new ResearchStore(db.raw);
  const ins = db.raw.prepare(
    "INSERT INTO corpus_docs (url, title, snippet, topic, provider, source_type, date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  );
  ins.run(
    "https://example.invalid/rm2-fixture-1",
    "Synthetic corpus doc 一号文档",
    LEAK_MARKERS.corpusText,
    "rm2-fixture-topic",
    "synthetic",
    "fixture",
    "2026-01-01",
    "2026-01-01T00:00:00.000Z",
  );
  ins.run(
    "https://example.invalid/rm2-fixture-2",
    "Second corpus doc 二號文檔",
    `${LEAK_MARKERS.corpusText} trailing`,
    "rm2-fixture-topic",
    "synthetic",
    "fixture",
    "2026-01-02",
    "2026-01-02T00:00:00.000Z",
  );

  return {
    db,
    jobId: job.id,
    counts: { jobs: 2, sections: 1, reports: 1, corpus_docs: 2 },
  };
}
