# Completed cloud research retention

This server-only module materializes one completed, owner-bound research job into the existing `model_runs` store. It does not run a provider, create a queue, accept arbitrary client artifacts, change migrations or grants, publish a report, or execute trades. The HTTP composition must fetch the artifact from the fixed authenticated backend after an owner-scoped completed-job lookup. GET operations never retain a run.

## Interface

`index.ts` exposes `retainResearchArtifact`, `getResearchRun`, `listResearchRuns` and `researchRunEvent`. Every wrapper rechecks exact skill entitlement, actor identity and all four research/persistence/history/event feature flags before constructing stores. The injected service is an internal test seam, not an authorization bypass for routes.

`SavedResearch` contains `runId`, `jobId`, `skillId`, `modelId`, `version`, `createdAt`, `completedAt`, original validated `input`, full backend `artifact`, structured `result`, three backend content hashes, `mode`, and `reviewStatus: needs-human-review`. List returns `{runs,nextCursor}` with default 25 and maximum 50. JSON/HTML export returns `{eventId,artifact,contentType}` only after the immutable event append succeeds. Feedback accepts helpful/not-helpful and at most 2,000 comment characters. No CSV export is represented as supported for narrative research.

## Integrity and persistence

An exact fourteen-skill whitelist comes from the portal catalog and is checked against backend methods in tests. The completed envelope, raw input normalization, source packet, exact quotation spans, fact references, deterministic calculations, task-specific analysis shape, complete AI-review coverage, propagated uncertainty, required limitations, model-identity disclosure, and hashes are checked by the shared pure engine validator. Result validation does not rerun AI or turn AI review into human verification.

The deterministic idempotency key binds owner + exact skill + backend job ID. Changed content for that identity is a conflict, including after an uncertain commit. Every successful write is re-read through owner history. Reads, lists, feedback and exports recompute the expected saved columns and all seven Model hashes; mismatched rows fail closed. A blocked or draft release is not readable through this module. Retired matching releases remain readable.

The complete original packet/result/model metadata is stored in `runtimeManifest.financeLabResearch.artifact`. `result.financeLabResearch` preserves typed analytical output; the existing numeric ComputeResult fields contain finite coverage/calculation/item counts, not a fabricated investment score. Source references retain locators, dates, hashes and unverified authenticity. Backend hash fields are bare lowercase SHA-256; Model's seven column hashes carry `sha256:`. Neither is a signature or proof of financial correctness. A fully privileged attacker able to replace every record and recompute every hash is outside this integrity mechanism's threat boundary.

Existing `serverTrialEventStore().append` is used after this module's integrity checks. The old ten-skill `TrialRunSchema`/generic authorizer is deliberately not invoked for these fourteen IDs. Export reads frozen content, escapes every report/source field, preserves full provenance, and never regenerates the model answer. Comments remain JSON data; any future UI must render them as text.

## Additive release seed required before enabling

For each research catalog skill, use model ID `finance-lab-research-` plus the canonical ID with dots replaced by hyphens. Seed `model_versions` with version/input/output schema `2.0.0`, environment `production`, status `active`, and both engine/shared-engine digests equal to `RESEARCH_RELEASE_DIGEST` in `release.ts`. Use the implementing release commit as source provenance and include `{schema:'finance-lab-research-retention/v2',skillId,backendVersion:'2.0.0-supplied-source'}` in the definition manifest. Assert existing rows match instead of silently overwriting them. Existing grants and earlier 0.1.1 skill packages remain unchanged.

`release-manifest.json` hashes fourteen bounded source files, including all nine packaged pure engine/type files and five retention/contract modules. `release.ts` holds that manifest's digest without runtime filesystem access; tests detect omitted files and source drift. It is not a digest of the entire deployment or third-party dependencies. Future incompatible contract changes need a new version and frozen reader rather than repinning existing history in place.

The existing RunStore preflight exposes active version only, not release digest. Post-write reads verify the database release digest before returning success; deployment must validate the exact seed before enabling requests to avoid retaining an unreadable row under a misconfigured version. No broad generic replay support is claimed: reanalysis enqueues a new backend job from retained input, not byte-identical regeneration.

## Validation and remaining integration gates

From `portal-v2`, run `npx vitest run tests/finance-lab-v2/research-retention.test.ts tests/finance-lab-v2/research-retention-auth.test.ts tests/finance-lab-v2/research-retention-release.test.ts`. These deterministic tests use stubbed providers and in-memory store ports; they do not claim a live cloud receipt, Supabase migration acceptance, semantic report quality, or cross-model independence in production.

The portal consumes the byte-identical pure TypeScript snapshot under `../research-source`, so a portal-only source upload includes all retention validation/rendering dependencies. Its development-only sync script and drift tests compare the nine allowlisted files against canonical `research-backend` sources; see the snapshot README for the required final re-sync and separate release-pin update. No Mac application, shell process, local provider endpoint, credential file, or filesystem read exists in the retention request path. Root-owned acceptance still needs the real release seed, authenticated Supabase persistence/RLS and event append, fixed backend integration, production bundle verification, and a deployed Mac-independent run/export/feedback receipt.
