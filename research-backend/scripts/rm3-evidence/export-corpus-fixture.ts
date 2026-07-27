#!/usr/bin/env tsx
// RM-3 (ADR-RM-006): export the frozen corpus fixture in a language-agnostic form so a
// non-JavaScript backend (PostgreSQL, pgroonga, anything) can be loaded with the exact
// same 200 documents. Writes docs/evidence/rm2/corpus-fixture.json.
// The file is committed; this script exists so the export is reproducible, not so it is
// regenerated in CI. Digest drift is caught by tests/corpus-parity.test.ts.
import { writeFileSync } from "node:fs";
import {
  buildFixtureDocs,
  fixtureSha256,
  querySetSha256,
  PARITY_QUERIES,
  CORPUS_FIXTURE_PATH,
} from "../../tests/fixtures/corpus-fixture";

const docs = buildFixtureDocs();
const portable = {
  schema: "rm2-corpus-fixture/1",
  generator: "research-backend/tests/fixtures/corpus-fixture.ts buildFixtureDocs()",
  note: "Frozen RM-2 parity corpus. Expected results live in corpus-parity.json. Do not edit by hand.",
  fixtureSha256: fixtureSha256(docs),
  querySetSha256: querySetSha256(),
  docCount: docs.length,
  queries: PARITY_QUERIES,
  docs,
};
writeFileSync(CORPUS_FIXTURE_PATH, `${JSON.stringify(portable, null, 2)}\n`);
process.stdout.write(`fixtureSha256=${portable.fixtureSha256}\nquerySetSha256=${portable.querySetSha256}\nwrote ${CORPUS_FIXTURE_PATH}\n`);
