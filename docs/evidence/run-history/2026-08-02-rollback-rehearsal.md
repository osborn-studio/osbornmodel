# Model version rollback rehearsal — 2026-08-02

Scope: disposable local Supabase clone, PostgreSQL 17. Production was not changed.

The executable rehearsal is `portal-v2/supabase/rehearsal/0009_model_version_rollback_acceptance.sql` and always runs inside a rolled-back transaction. It proves:

- activating a successor makes an old application release fail closed rather than stamp the wrong artifact;
- rollback reactivates the prior version only for new runs and preserves the successor as retired metadata;
- the original pre-activation run remains immutable;
- a post-rollback new run binds the exact prior version; and
- the original run remains replayable and produces a distinct, linked `identical` run.

Observed result on 2026-08-02:

```text
prior_version_reactivated = 1
successor_preserved_retired = 1
original_new_and_replay_preserved = 1
all_evidence_bound_to_exact_prior_artifact = 1
0009 model version rollback acceptance: PASS
```

This is rollback evidence, not authorization to activate or roll back a production model version.
