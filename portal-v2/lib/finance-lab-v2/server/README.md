# Calculation candidate server boundary

This additive boundary serves only the five `2.0.0` supplied-input calculation candidates. It does not import the original ten finance adapters, `TrialRunSchema`, `financeTrial`, or `verifyFinanceRun`; those contracts remain unchanged. It reuses `SupabaseRunStore` (`record_model_run`/`record_model_replay`), the cookie-bound owner history store/RLS, shared atomic run rate limits, and append-only `trial_run_events`.

## Transport

Every request uses `/api/finance/lab/calculations?skillId=<canonical ID>`. Exact current skill authorization is checked before access to sample data or saved runs. Writes with an Origin header from another origin are rejected.

- `GET &sample=true` returns `{input,sampleId,version,status}`.
- `GET &runId=<uuid>` returns `SavedCalculation` from `runtime.ts`.
- `GET` lists owner runs, with optional `limit=1..25` and `cursor=<opaque>`. Returns `{runs,nextCursor}`; it never returns another owner's entries.
- `POST {action:"sample",idempotencyKey}` runs the fixed synthetic example.
- `POST {action:"run",input,mode,derivedFromSampleId?,idempotencyKey}` validates and saves supplied inputs. Mode is `sample`, `sample_derived`, or `user`. Derived mode requires the exact GET-provided `sampleId`, retaining the kernel's synthetic input mode. A nonderived user run requires `inputMode:"user_provided"` (inside `base` for sensitivity). Exact sample mode rejects edits.
- `POST {action:"replay",runId,idempotencyKey}` recomputes only retained inputs and mode with this exact pinned version. Drift or evidence mismatch is a conflict, never a silent new version.
- `POST {action:"feedback",runId,rating,comment?}` appends an owner-bound event; rating is `helpful` or `not-helpful`.
- `POST {action:"export",runId,format}` returns an immutable-snapshot JSON or escaped HTML download and appends an export-prepared event. This event is not proof the browser downloaded the file. CSV/XLSX are not supported.

Errors are `{error:{code,message,details?}}`. Field validation is 422, missing runs 404, evidence/version/idempotency conflicts 409, excessive bodies 413, rate limits 429, disabled/unavailable services 503. Request bodies are streaming-bounded to 1 MiB, including requests without Content-Length. Feedback is bounded to 2,000 characters. Error responses do not include internal errors, credentials or stack traces. All responses are private/no-store.

The saved envelope is `{runId,createdAt,modelId,input,output,meta,replayResult}`. `meta` includes `mode`, `derivedFromSampleId`, `version`, `inputHash`, `outputHash`, exact kernel digest, owner/skill/model identity and supplied sample identity. Type-only frontend imports are allowed; runtime modules are server-only. The transport response is preferable to importing descriptor internals into UI.

## Integrity and cloud activation

`runtime_manifest.financeLabCalculation` is a distinct strict metadata namespace, not a first-ten `financeTrial`. Inputs are retained as JSON payloads through the existing run-store interface. Output is nested under `result.financeLabCalculation` with a numeric generic-model display summary. Reads verify owner, exact skill/model, active-or-retired pinned version, schemas, input/output/config/provenance/snapshot/request/execution hashes, sample identity, checks, warnings, source references, summary, and metadata. The pinned calculation is recomputed to compare with saved results; a changed implementation digest or output is rejected. `provenanceStatus` stays `partial` because source authenticity/completeness is not established merely by supplied metadata.

Activation requires all of these, otherwise the route fails closed:

- `VERCEL=1` (provided by Vercel itself).
- `FINANCE_LAB_V2_CALCULATIONS_ENABLED=true`.
- `RUN_PERSISTENCE_ENABLED=true`.
- `RUN_HISTORY_ENABLED=true`.
- `RUN_REPLAY_ENABLED=true`.
- `FINANCE_TRIAL_EVENTS_ENABLED=true`.

Unit/HTTP tests inject dependencies, not a production environment escape hatch. Pure tests are not evidence of deployed Vercel execution, database RLS, authenticated browser usability, successful event persistence, or Mac-off cloud independence. The root integration owner must verify those separately before claiming rebuild/release.

## Additive database prerequisites for the integration owner

Seed five distinct model IDs from `MODEL_IDS` in `contract.ts`, all version/input-schema/output-schema `2.0.0`, environment `production`. An active database row enables runtime only under all application flags and exact existing skill grants; seeding is not a public-release claim. Engine/shared digest:

`sha256:be4da61abc01f77b362c0b55d4ff34b1cdc1e3d374359e083e96ea4a26e72d80`

The reviewed implementation source commit is `6e7ab759844fffe37b82da9209f5a24d4638ea2a`. The audited upstream reference is separately `49c72dd654204251a38de06cdd85e84dde2b287d`, not the source of copied code. The owned identity test reconstructs the digest from the exact five calculation TypeScript files. No migration, grants, first-ten registry/schema, hosting configuration, or deployment was changed by this server increment. This supersedes the pre-release candidate digest; snapshots using the old digest are rejected as version conflicts, never silently reinterpreted under the changed calculation.

No metadata run-ID rewrite trigger is needed: run IDs are returned by the existing SQL store and appear in the validated saved envelope, while the namespaced manifest binds the actor/skill/model/input/output/mode/replay identities. If the root adds further database-side metadata constraints, align them with `metadataSchema`; do not reuse the first-ten financeTrial trigger.
