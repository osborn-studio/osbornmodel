# OsbornModel research service status

## Current status

[![Production availability](https://github.com/gilosbornhello/re-fund-ai/actions/workflows/rm2-availability.yml/badge.svg?branch=main)](https://github.com/gilosbornhello/re-fund-ai/actions/workflows/rm2-availability.yml)
[![Deep synthetic proof](https://github.com/gilosbornhello/re-fund-ai/actions/workflows/rm2-synthetic-proof.yml/badge.svg?branch=main)](https://github.com/gilosbornhello/re-fund-ai/actions/workflows/rm2-synthetic-proof.yml)

- Public readiness contract: <https://research-api.osbornmodel.com/ready>
- Active incidents: <https://github.com/gilosbornhello/re-fund-ai/issues?q=is%3Aissue+is%3Aopen+label%3Aservice-status>
- Availability history: <https://github.com/gilosbornhello/re-fund-ai/actions/workflows/rm2-availability.yml>
- Deep business-check history: <https://github.com/gilosbornhello/re-fund-ai/actions/workflows/rm2-synthetic-proof.yml>

The availability workflow checks the fixed Tencent production origin every five
minutes from GitHub-hosted infrastructure. It requires HTTP 200,
`ready: true`, and `bridgeExpired: false`. A failure creates one GitHub incident,
labels it `service-status`, and attempts to assign it to the repository owner.
Repeated failures update the same incident. The first recovery comments on and
closes it. The workflow never receives a production credential and spends no LLM
or search-provider quota.

The deep synthetic workflow runs every six hours with repository secrets. It checks
authentication boundaries and business behavior without creating a research job.
Its reports contain only sanitized metadata and are guarded against bearer leakage.

## Incident response

1. Open the failed workflow run linked from the incident. Distinguish an origin
   outage from a GitHub runner failure.
2. Probe `/ready` and `/health` directly. Do not print authenticated response bodies
   or any provider credentials.
3. Inspect the Lighthouse container, nginx, encrypted-volume mount, memory, and disk
   state using the host ownership boundaries in `deploy/tencent/README.md`.
4. Repair or roll the cloud service first. **Do not repoint Vercel to the Mac or a
   stale SQLite snapshot.** PostgreSQL repair, independent restore, and application-image
   rollback are defined in `research-backend-cloud-rollback.md`.
5. Leave the incident open until the independent availability workflow closes it on
   a real recovery.

## Legacy Mac invariant

The following user launch services must remain booted out **and disabled**:

- `com.refundai.backend`
- `com.refundai.tunnel`
- `com.refundai.health`

The health service is especially hazardous: its old tunnel-rotation behavior can
rewrite the Vercel production origin. The three services are not rollback targets.
Re-enabling any of them requires a new, explicit architecture decision;
`com.refundai.health` must not be re-enabled without first removing that rewrite behavior.
