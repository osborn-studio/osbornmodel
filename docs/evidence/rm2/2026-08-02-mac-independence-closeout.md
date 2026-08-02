# RM-2 C1 Mac-independence closeout — 2026-08-02

## Decision

**C1 accepted.** OsbornModel production no longer depends on the Mac mini for
traffic, state, recovery of ordinary restarts, or monitoring. This acceptance uses
the accumulated isolation and independent synthetic record; it does not claim a new
theatrical 72-hour physical power-off test.

## Evidence window

- Cloud cutover completed at `2026-07-26T14:16:00Z`.
- Controlled Mac isolation began at `2026-07-26T14:53:23Z` and its 31m41s entry test
  completed with a real cloud research job, report retrieval, history continuity,
  nine continuous probes, and a 12/12 authenticated suite.
- At `2026-08-02T13:55:29Z`, the production-route observation window was **167.04
  hours**, exceeding the 72-hour gate by 95.04 hours.
- During that window, 28 scheduled GitHub deep synthetic runs completed: **26
  succeeded and 2 failed**. The failures are retained rather than hidden:
  - run `30217069727` on 2026-07-26 did not start any workflow step;
  - run `30485471233` on 2026-07-29 detected a transient `pitch` HTTP 502 while the
    other nine checks passed. Later scheduled checks recovered.
- The latest observed scheduled run, `30750835812`, passed at
  `2026-08-02T13:52:27Z`.

The record above proves multi-day cloud operation and independent detection. It does
**not** assert that the three legacy launch services stayed continuously unloaded:
the 2026-08-02 closeout check found that a later Mac restart had loaded them again.
They were serving no production traffic, but the stale health watchdog still had the
ability to rewrite Vercel. The closeout therefore booted out all three services and
set persistent per-user launchd disable overrides. The Mac listener on port 8990 was
then closed.

## Closeout probes

Observed after the permanent-disable correction on 2026-08-02:

| Check | Result |
|---|---|
| `com.refundai.backend` | booted out; disabled |
| `com.refundai.tunnel` | booted out; disabled |
| `com.refundai.health` | booted out; disabled |
| Mac TCP 8990 | closed |
| `research-api.osbornmodel.com` DNS | `43.160.240.156` (stable Tencent origin) |
| Production `/ready` | HTTP 200; `ready=true`; `bridgeExpired=false` |
| Production `/jobs` without bearer | HTTP 401 |
| `osbornmodel.com` | HTTP 307 to the login boundary |
| GitHub synthetic secrets | `SHADOW_ORIGIN` and `SHADOW_BEARER` present; values never read or printed |

## Monitoring and owner visibility

- `.github/workflows/rm2-availability.yml` is the independent, spend-free
  availability and alert layer. It probes every five minutes, creates one labeled
  GitHub incident on failure, attempts to assign it to the repository owner, updates
  it on repeated failures, and closes it only after recovery.
- `.github/workflows/rm2-synthetic-proof.yml` remains the six-hour deep authenticated
  business-contract proof.
- `docs/runbooks/research-backend-service-status.md` is the owner-visible status and
  response surface, with live badges, run history, current incidents, and the public
  readiness endpoint.
- Tencent Cloud Monitor remains useful host telemetry but is not counted as an
  independent failure domain.
- osstack verification loop `loop_1c2bcd50-0cee-44cc-ac00-3fa657d89af6` passed 4/4
  discovered tasks. It repeatedly validated the workflow syntax and alert script,
  live production contract, Mac launchd disable overrides, closed local port, secret
  presence-only checks, and evidence invariants. The first tooling-path attempt is
  retained separately and is not counted as a pass.

## Rollback boundary

The Mac is a stale cold recovery target, not a hot standby. A full switch-back is
legal only after `research-backend/scripts/rm2/reverse-sync.sh` proves integrity,
row counts, schema digest, logical digest, and FTS-object parity, followed by an
atomic restore of both `RESEARCH_BACKEND_URL` and `BACKEND_API_KEY`. The obsolete
health watchdog must remain disabled.

## Acceptance checklist

- [x] More than 72 hours of cloud production-route evidence
- [x] Real business closure while the Mac services were isolated
- [x] Stable non-Quick-Tunnel production origin
- [x] Mac legacy services booted out and persistently disabled
- [x] Independent availability check outside Tencent and the Mac
- [x] Actionable owner-visible DOWN/RECOVERED incident delivery
- [x] Deep authenticated synthetic evidence retained
- [x] Executable reverse-sync and atomic rollback contract
- [x] Failures and residual limitations recorded without embellishment

## Activation proof after merge

- PR [#54](https://github.com/gilosbornhello/re-fund-ai/pull/54) merged to `main`
  at `ecdde8c99335a20034349778b81241af53e69c55`; all three required CI checks
  passed.
- Availability dispatch
  [30751315314](https://github.com/gilosbornhello/re-fund-ai/actions/runs/30751315314)
  passed both jobs: the readiness contract passed and the status job reported
  `service operational; no active incident`. It also created the `service-status`
  label used by future outage incidents; there were zero open incidents.
- Deep synthetic dispatch
  [30751316531](https://github.com/gilosbornhello/re-fund-ai/actions/runs/30751316531)
  passed the spend-free business suite, bearer leak gate, and artifact upload on the
  merged commit.
