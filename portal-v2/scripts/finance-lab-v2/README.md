# Local PostgreSQL 17 finance-schema rehearsal

**This is not a deployed Supabase test or entire-schema equivalence claim.** Migration `0004_memory.sql` is explicitly omitted because local PostgreSQL 17 lacks pgvector and no finance migration depends on its memory/vector objects. That migration remains unchanged. Every other migration `0001`–`0028` is applied unchanged with `psql -X -v ON_ERROR_STOP=1`. No fake vector type/extension is created.

From `portal-v2`:

```sh
node scripts/finance-lab-v2/rehearse-postgres.mjs --through=28
```

Use `--through=27` only for the five-calculation intermediate rehearsal. Missing numbered migrations fail before starting PostgreSQL. The script pins `/opt/homebrew/opt/postgresql@17/bin` and verifies major version 17; it never uses a default PostgreSQL 18 service. Local development dependencies are `pg` from the sibling backend installation and `esbuild` from the portal installation.

Each run creates a private `/tmp/finance-pg17-XXXXXX` directory and a new cluster. TCP is disabled; the only socket is inside that private directory with mode 0700. No database URL, production credentials, preexisting cluster, global configuration, extensions, system service, deployment or member grants are used. Local `auth.users`, `auth.uid()`, `auth.role()` and test roles/default privileges imitate only the SQL prerequisites; they do not validate JWT signatures, GoTrue, PostgREST, hosted Supabase role defaults, HTTP authorization or real account entitlements.

The script stops its own cluster in `finally`, including failed migration/assertion runs. It retains the stopped task-owned data, PostgreSQL log and `receipt.json` for inspection. The receipt includes exact SHA-256 hashes of applied migrations, assertions, omissions, status and shutdown state. A changed migration or release digest requires a fresh rehearsal; an earlier receipt is not proof of newer bytes.

## What is asserted

- Pre-candidate model-version rows and member grants remain unchanged.
- Exact 5/19 additive model count, earlier finance version digest immutability, and all candidate digest immutability.
- Actual `record_model_run` SQL service-role RPC accepts each candidate and reuses an idempotent run; conflicting requests fail.
- Missing namespace, wrong skill, wrong owner and wrong release-digest bindings fail.
- Authenticated owner table/history/event reads work; cross-owner reads return no rows; anonymous reads are absent or denied.
- Authenticated/anonymous run RPC writes and authenticated direct mutations fail; retained run output and service-role event updates are immutable.

Five calculation inputs are explicit SQL-binding fixtures, not independently validated financial outputs. Fourteen research records are built by the real packaged engine, artifact validator and retention mapper using local deterministic provider fixtures; generated claims are unavailable/uncertain and explicitly synthetic. These exercise actual artifact/version/context shapes without network calls. They are not evidence of AI semantic quality, real source authenticity, live provider completion, cloud persistence or production RLS behavior.

## Latest executed result

PostgreSQL `17.10 (Homebrew)`: 27 unchanged migration files through `0028` applied (only `0004` omitted), all 19 candidate records exercised, **392 assertions passed**, cluster stopped. Receipt: `/tmp/finance-pg17-MPNmnm/receipt.json`. This result covers the migration hashes in that receipt, before any subsequent release-pin updates. Global TypeScript and owned script lint checks also passed.
