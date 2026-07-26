# Runbook: research-backend cloud deploy (Render) — Gates B1/B2 provisioning

- Status: SKELETON — no provisioning has happened. Owner Gates B1 (platform
  account/billing) and B2 (secret rotation) are **CLOSED** as of this commit.
- Authority: RM-2 plan `2026-07-26-osbornmodel-rm2-cloud-backend-deployment.md`
  (sha `027f2125`) §9; platform decision ADR-RM-001 (Render Starter + 5 GB
  encrypted disk, region Oregon US-West, ceiling US$30/mo incl. monitoring,
  UptimeRobot primary monitor); data governance ADR-RM-002; SQLite bridge
  ADR-RM-003.
- Marking convention: every step tagged **[OWNER]** may only be performed by
  the owner, by hand, in the platform UI/CLI under the owner's identity.
  Untagged steps are agent-side and touch no secrets. **No secret value may
  ever transit chat, git, osstack events, command arguments, or logs.**

## 0. Preconditions (verify before starting)

- [ ] PR E merged: `scripts/rm2/shadow-smoke.ts` + inert
      `.github/workflows/rm2-synthetic-proof.yml` are on `main`.
- [ ] `research-backend` CI green on `main` (both required jobs + bridge-expiry
      gate PASS).
- [ ] Production image builds locally from `research-backend/Dockerfile`
      (digest-pinned `node:22.22.1-slim` base, non-root `node` user,
      abi-gate entrypoint, HEALTHCHECK `/ready`).
- [ ] Owner explicitly re-opens Gates B1/B2 in writing. Without that, STOP.

## 1. Gate B1 — Render account, workspace, billing [OWNER]

1. **[OWNER]** Create/sign in to the Render account with the owner identity;
   enable 2FA. Do not create shared logins; agent access, if ever granted, is
   a separate restricted service identity (ADR-RM-002).
2. **[OWNER]** Create (or reuse) a workspace on the Hobby tier ($0 base).
   Restrict membership to the owner + service identities only.
3. **[OWNER]** Attach billing. Re-verify at this moment that published prices
   still match ADR-RM-001 (Starter $7/mo, disk $0.25/GB-mo; >25% adverse
   change reopens only the cost-ceiling section of the ADR).
4. **[OWNER]** Confirm the monthly ceiling: platform + monitoring ≤ US$30/mo
   (expected ≈ $8.25 Render + UptimeRobot Solo).

## 2. Gate B1 — service provisioning (deploy-from-Docker-image flow)

1. **[OWNER]** New Web Service → deploy the repo's `research-backend/Dockerfile`
   (Render builds the image from the Dockerfile; the base image is
   digest-pinned so the build is reproducible) — or push a locally built image
   to a registry Render can pull, if the image-registry flow is preferred.
2. **[OWNER]** Region: **Oregon (US-West)** (ADR-RM-001; latency-critical peer
   is Vercel `sfo`).
3. **[OWNER]** Instance type: **Starter (512 MB / 0.5 CPU)** — never
   scale-to-zero. Upgrade path Standard 2 GB stays inside the ceiling.
4. **[OWNER]** Attach a **5 GB persistent disk**, mount path
   `/var/lib/osbornmodel`. (Render enforces single-instance for disk-backed
   services — this is our required single-writer property; do not attempt to
   scale out.)
5. **[OWNER]** Health check path: **`/ready`**.
6. **[OWNER]** Keep platform access restricted to owner + service identities.
7. Agent-side (docs only): record service name, region, instance type, disk
   size, and the stable `*.onrender.com` origin (non-secret) in
   `docs/evidence/rm2/EXECUTION_LEDGER.md`.

## 3. Gate B2 — secrets (names only; values ONLY into Render's secret manager)

**[OWNER]** Generate NEW values (do not reuse Mac-era values) directly in the
Render dashboard environment editor. Set, by name (per
`research-backend/src/config.ts`):

Required:

- `BACKEND_API_KEY` — newly generated high-entropy bearer for this shadow.
- `NODE_ENV` = `production` (activates the db-path guard).
- `DATABASE_PATH` = `/var/lib/osbornmodel/research.db`.
- `DATA_ROOT` = `/var/lib/osbornmodel`.

LLM providers (as decided by the owner's provider setup):

- `PRIMARY_PROVIDER`, `PRIMARY_API_KEY`, `PRIMARY_BASE_URL` (optional),
  `PRIMARY_MODEL`.
- `VERIFIER_PROVIDER`, `VERIFIER_API_KEY`, `VERIFIER_BASE_URL` (optional),
  `VERIFIER_MODEL`.

Search providers (Brave-first router per 2026-07-14 owner decision):

- `SEARCH_PROVIDER` (usually `router`), `BRAVE_SEARCH_API_KEY`,
  `BRAVE_ANSWER_API_KEY` (optional), `ANYSEARCH_API_KEY` (optional),
  `SEARCH_API_KEY` (legacy tavily only).

Optional tuning: `PORT` (default 8990), `JOB_TIMEOUT_MS`, `JOB_CONCURRENCY`.

Rules:

- **[OWNER]** Values are typed/pasted only into Render's encrypted env editor.
  Never into chat, git, terminal commands visible to the agent, or logs.
- **[OWNER]** Retain old Mac credentials only through the bounded rollback
  window (plan §9 Step 2), then revoke them.

## 4. Agent-side verification (after B1/B2, no secrets seen)

1. Owner exports `ORIGIN` (non-secret) and `SHADOW_BEARER` into the agent's
   process environment via a secret-safe channel (e.g. typed by owner into the
   shell env of the run, never into chat/git). Then:

   ```sh
   cd research-backend
   ORIGIN=https://<service>.onrender.com SHADOW_BEARER=… \
     npx tsx scripts/rm2/shadow-smoke.ts --out shadow-smoke-report.json
   ```

   Full run (includes the LLM-spending diligence job journey). For spend-free
   re-runs add `--skip-jobs`.
2. Restart behavior: run with `--wait-restart`, and while the script waits,
   **[OWNER]** trigger a service restart in the Render dashboard. The script
   must observe `/ready` 503→200 within the bounded window.
3. Append to `docs/evidence/rm2/EXECUTION_LEDGER.md`: timestamps, status
   codes, latencies, correlation IDs, output digests — **never payload bodies
   or secrets** (the report JSON already satisfies this).

## 5. Monitoring wiring (ADR-RM-001)

1. **[OWNER]** UptimeRobot (Solo plan) — PRIMARY monitor, outside Mac /
   Vercel / Cloudflare / Render:
   - keyword monitor on `GET https://<service>.onrender.com/ready`
     asserting `"ready":true`;
   - keyword alert on `"bridgeExpired":true` (ADR-RM-003 red flag);
   - alert contacts: owner.
2. **[OWNER]** GitHub repo secrets (Settings → Secrets and variables →
   Actions): set `SHADOW_ORIGIN` and `SHADOW_BEARER`. This un-inerts
   `.github/workflows/rm2-synthetic-proof.yml` (supplemental proof runner,
   every 6 h, spend-free `--skip-jobs`, report artifact only).
3. Agent-side: trigger one `workflow_dispatch` run, confirm PASS and that the
   uploaded artifact contains no secrets; ledger the run URL + conclusion.

## 6. Rollback / abort

- Provisioning failure at any B1/B2 step: stop, ledger the failure
  (non-secret), leave Gates closed; Fly.io `sjc` is the priced fallback
  (ADR-RM-001) and requires a fresh owner go-decision, not an ad-hoc swap.
- **[OWNER]** If aborting after secrets were set: delete the Render service
  and disk, revoke the new provider keys, keep Mac-era credentials in place.
