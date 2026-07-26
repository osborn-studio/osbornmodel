# Runbook: research-backend cloud rollback (Tencent Cloud CVM, ap-singapore)

- Status: **SKELETON — no cutover has happened.** This is the rehearsal/emergency
  procedure for reverting the Vercel production backend origin away from the Tencent
  Cloud CVM. It provisions nothing.
- Authority: RM-2 plan `2026-07-26-osbornmodel-rm2-cloud-backend-deployment.md`
  (sha `027f2125`) §11 Step 5; **ADR-RM-001** (Tencent CVM ap-singapore), **ADR-RM-002**
  (data governance), **ADR-RM-003** (bounded SQLite bridge, rollback boundary).
- Companion runbooks: `research-backend-cloud-deploy.md`,
  `research-backend-cloud-restore.md`.
- Marking convention: **[OWNER]** steps only the owner performs (Vercel env, Tencent
  console, Mac power/launchd, secret handling). **No secret value ever transits chat,
  git, osstack events, command arguments, or logs.** Never print `RESEARCH_BACKEND_URL`,
  bearer, or provider key **values**.

## When to roll back

- A production smoke test fails after the Vercel cutover (plan §11 Step 3).
- The Tencent CVM origin is unhealthy beyond the outage budget (ADR-RM-001: single
  unplanned outage > 30 min) and cannot be restored in place quickly.
- A rehearsal (plan §11 Step 5) — a **no-write** drill proving the path works.

## Rollback boundary (read first — ADR-RM-003)

RM-2 uses a **write-freeze, single-move** cutover: production data moves exactly once,
under freeze, from the Mac to the Tencent CVM. Consequences for rollback:

- A **lossless** rollback to the Mac is only possible **before any cloud-authoritative
  write** has occurred, OR within the exact observation window the ledger records at
  cutover (plan §10 Step 5). The ledger states: last Mac-authoritative write time,
  first cloud-authoritative write time, whether rollback can discard cloud writes, and
  the maximum lossless-rollback window.
- **No improvised dual-write, merge, or reconciliation is allowed.** If cloud writes
  exist beyond the window, rolling back to the Mac means those writes are captured by a
  fresh cloud backup first (restore runbook) and reconciled deliberately, not merged
  live.
- The Mac origin must remain **healthy and unchanged** through the bounded rollback
  window (do not repurpose the Mac backend during this window).

## A. Vercel origin rollback (primary lever) [OWNER]

The only production change at cutover was `RESEARCH_BACKEND_URL`. Rollback reverses
exactly that — nothing else.

1. **[OWNER]** Confirm the **Mac origin remains healthy** (the pre-cutover
   `trycloudflare.com`/Named-Tunnel origin or its documented replacement) — hit its
   `/ready` and confirm `"ready":true` without printing the URL.
2. **[OWNER]** In Vercel production, set `RESEARCH_BACKEND_URL` **back to the Mac
   origin value** (entered through Vercel's env UI, value never shown in chat/git).
   Do **not** change the frontend contract or the backend Bearer in the same step
   unless the documented rotation requires it.
3. **[OWNER]** Redeploy Vercel production (or use Vercel's environment/deployment
   rollback) so the new env takes effect. Verify the documented Vercel env-rollback
   command works **without exposing values**.
4. Agent-side: run the production smoke suite (authenticated) against the restored
   origin — diligence, research, search, pitch, DCF generate + recompute, history,
   unauthenticated-denial. Record status/latency/correlation-id/digests only in the
   ledger.
5. **[OWNER]** During a **rehearsal**, do **not** create new jobs; after confirming the
   path, restore the origin to the Tencent CVM (repeat step 2 with the cloud origin)
   and re-verify.

## B. Container-level rollback on the CVM (if the origin stays Tencent) [OWNER]

If the problem is a bad image, not the platform, roll the container back without
touching Vercel:

1. **[OWNER]** On the CVM, `docker compose` pull and run a **prior known-good TCR image
   tag** (image tags are immutable; TCR retains prior tags). The CBS data disk is
   independent of the image, so the database is unaffected.
2. **[OWNER]** Confirm `/ready` returns `"ready":true` and `"bridgeExpired":false`
   (unless past expiry, per ADR-RM-003).
3. Agent-side: re-run `scripts/rm2/shadow-smoke.ts --skip-jobs` against the origin;
   ledger the result.

## C. Full platform abort (Tencent → back to Mac, keep Mac authoritative) [OWNER]

If Tencent must be abandoned during the bounded window:

1. Do **A** (Vercel origin → Mac).
2. **[OWNER]** Stop the Tencent backend container (`docker compose down`) so it cannot
   take further writes. Do **not** delete the CBS data disk yet — it holds any cloud
   writes needed for reconciliation (restore runbook).
3. **[OWNER]** Take a final Tencent-side backup (`rm2:backup` → COS, or a CBS snapshot)
   **before** any teardown, so no cloud write is lost even if reconciliation is
   deferred.
4. **[OWNER]** Only after reconciliation is decided: detach/delete the CBS data disk,
   delete the CVM (if newly provisioned), disable SSM secrets, revoke the new provider
   keys. Keep Mac-era credentials in place while the Mac is authoritative.
5. Ledger (non-secret): time of origin flip, Mac `/ready` proof, final Tencent backup
   SHA-256 + inventory counts, and the reconciliation decision.

## D. Verification checklist (any rollback)

- [ ] Vercel production `RESEARCH_BACKEND_URL` points at the intended origin (verified
      by behavior, not by printing the value).
- [ ] `/ready` on the active origin returns `"ready":true`.
- [ ] Authenticated production smoke suite passes; unauthenticated routes return 401.
- [ ] **No production request reaches a `trycloudflare.com` origin** (a §12
      failure criterion) — confirm the active origin is the intended Mac or Tencent
      URL.
- [ ] Financial golden outputs (DCF recompute) unchanged.
- [ ] Ledger row appended with timestamps, correlation IDs, and digests only.
