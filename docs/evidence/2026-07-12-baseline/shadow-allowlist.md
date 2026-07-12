# Shadow-Allowlist Statement

Contract: **ct_769aa4e5bb41** (Increment 0).

The internal shadow cohort for OsbornModel model-versioning rollout is defined **by role, not
by identity**: it is the account(s) with `role = 'admin'` in the `profiles` table — currently
exactly one, the owner. The `profiles.role` column is constrained to `('user','admin')` and
the `is_admin()` predicate is `role = 'admin'` (see
`portal-v2/supabase/migrations/0001_identity_access.sql`), so the cohort is a live database
predicate that needs no hard-coded list to maintain. This file deliberately contains **no
email address, no user UUID, and no token** — the cohort is described only as
"`profiles` where `role='admin'` (exactly one account)", which is the complete and sufficient
specification.
