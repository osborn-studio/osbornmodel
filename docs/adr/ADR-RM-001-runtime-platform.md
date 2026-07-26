# ADR-RM-001: Runtime Platform for the Cloud research-backend

- Status: Proposed (awaiting Owner Gate B0)
- Date: 2026-07-26
- Deciders: Owner (Gate B0); drafted by RM-2 maker, independently reviewed by Codex
- Plan authority: `2026-07-26-osbornmodel-rm2-cloud-backend-deployment.md` (sha `027f2125`), Section 7 Step 1

## Context

RM-2 must move the existing Node 22 `research-backend` off the Mac mini onto a
managed container platform without changing its runtime shape:

- one process, Hono HTTP server on port 8990; `/health` and `/ready` public,
  everything else Bearer-authenticated;
- `better-sqlite3` with a single SQLite WAL database file (~8 MB total today:
  40 jobs, 218 sections, 36 reports with embedded HTML, 200 corpus documents
  with an FTS5 trigram index);
- in-process queue with concurrency 3; a restart may fail queued/running jobs
  per the current contract;
- outbound HTTPS only, to OpenAI-compatible LLM endpoints and search APIs
  (Anthropic, OpenAI-compatible gateways, Tavily, Brave, DuckDuckGo, EDGAR,
  cninfo);
- storage and corpus-search ports landed in PR #31, so the SQLite
  implementation is bounded and replaceable; the RM-1 ABI gate and
  `runtime.json` pin require Node 22 (ABI 127) exactly.

Hard requirements from the plan (Section 7 Step 1):

1. always-on Node 22 container (no scale-to-zero);
2. encrypted persistent POSIX volume;
3. exactly one writable instance;
4. stable HTTPS origin;
5. secret manager;
6. automated restart;
7. independent backup export;
8. region and data residency;
9. egress and monthly total cost;
10. CLI/API automation for provisioning;
11. rollback support.

Any platform that requires scale-to-zero, offers only ephemeral storage, or
forces multiple SQLite writers is rejected outright.

## Candidates evaluated

Evaluated from official documentation read on 2026-07-26 (UTC). Every priced
claim below names its source page; prices are the published list prices on
that date and are inputs to a ceiling, not a contract. All figures are
re-verified at Gate B1 before any money is committed.

### Excluded without scoring (each fails a named hard requirement)

- Vercel Functions: request-scoped, time-limited execution; no persistent
  POSIX filesystem. Fails requirements 1 and 2.
- Cloudflare Workers: no POSIX filesystem at all (V8 isolates); Workers
  storage products (KV/D1/R2) are not a mountable volume for
  `better-sqlite3`. Fails requirement 2.
- AWS Lambda: scale-to-zero execution model with ephemeral `/tmp`; EFS
  attachment is NFS (multi-writer network filesystem, unsafe for SQLite
  WAL). Fails requirements 1-3.
- Google Cloud Run: in-memory filesystem; volume mounts are Cloud Storage
  FUSE or NFS, both documented as unsuitable for single-writer SQLite WAL;
  min-instances removes scale-to-zero but not the storage gap. Fails
  requirements 2-3.
- AWS App Runner: no persistent storage attachment for services. Fails
  requirement 2.

These are class rejections as of the read date; if one of these products
ships a durable single-writer POSIX volume later, it may be rescored in
RM-3, not retrofitted into RM-2.
- Hetzner VPS + Coolify (self-managed runner-up class): meets the raw
  capabilities cheaply, but reintroduces self-managed OS patching, disk
  encryption setup, secret handling, and restart supervision — the Mac-mini
  operational burden in different clothing, and no managed secret store.
  Rejected because RM-2's purpose is to remove single-operator
  infrastructure, not relocate it.

### Candidate A: Render (web service + persistent disk)

Sources: `render.com/docs/disks`, `render.com/docs/regions`,
`render.com/articles/how-much-does-cloud-application-hosting-cost-for-small-businesses`
(Render's own July 2026 cost article), `render.com/pricing` (all read
2026-07-26).

- Always-on: paid instances never sleep. Meets requirement 1.
- Encrypted persistent POSIX disk: "All disks are encrypted at rest, and so
  are their automatic daily snapshots." Disks are block storage mounted at a
  chosen path. Meets requirement 2.
- Exactly one writer: platform-enforced — "You can't scale a service to
  multiple instances if it has a disk attached." This turns our most
  dangerous operator error (accidentally scaling the SQLite writer) into a
  platform impossibility. Strongest candidate on requirement 3.
- Stable HTTPS origin: `*.onrender.com` plus custom domains with managed TLS.
- Secret manager: encrypted environment variables and secret files set via
  dashboard/API/CLI; never baked into images.
- Automated restart: health-check driven restarts; deploys stop the old
  instance before starting the new one (a few seconds of downtime — an
  accepted cost of the single-writer model, and it matches our cutover
  contract of zero in-flight jobs during deploys).
- Independent backup export: automatic daily disk snapshots retained at
  least 7 days, plus SCP/`magic-wormhole` file transfer, plus our own
  `rm2:backup` online-backup API over authenticated HTTPS. Three distinct
  export paths.
- Regions: Oregon, Ohio, Virginia, Frankfurt, Singapore.
- Cost (published 2026-07-26): Starter instance (512 MB RAM / 0.5 CPU)
  $7/month; persistent disk $0.25/GB-month (5 GB = $1.25); Hobby workspace
  $0/month including 5 GB egress bandwidth, overage $0.15/GB. Estimated
  steady state: $7 + $1.25 + ~$0 egress ≈ $8.25/month (backend responses
  transit to Vercel; report HTML is small; provider calls are mostly
  ingress). Standard instance (2 GB) upgrade path $25/month if 512 MB proves
  tight for FTS5 rebuilds.
- CLI/API automation: `render.yaml` blueprint (infrastructure-as-code),
  REST API, and CLI cover service, disk, env, and deploy automation.
- Rollback: one-click/API rollback to any previous successful deploy image;
  disk contents are independent of deploys.

### Candidate B: Fly.io (Machines + Volumes)

Sources: `fly.io/docs/about/pricing/`, `fly.io/docs/volumes/overview/`,
`fly.io/docs/machines/guides-examples/machine-sizing/` (all read 2026-07-26).

- Always-on: Machines run continuously unless auto-stop is configured;
  auto-stop is optional, not forced. Meets requirement 1.
- Encrypted persistent volume: encryption-at-rest on by default. Meets
  requirement 2 nominally, with a durability caveat: a Fly volume is a slice
  of an NVMe drive on the same physical host as the Machine. Fly's own docs
  warn that a single machine + volume risks total downtime and data loss on
  hardware failure and recommend at least two Machines and two volumes per
  app — advice that is architecturally incompatible with a single-writer
  SQLite deployment. Daily snapshots default to 5-day retention
  (configurable 1-60) and Fly states they "may not have your latest data."
- Exactly one writer: achievable (`min_machines_running = 1`, single
  machine) but enforced only by operator configuration discipline, not by
  the platform.
- Stable HTTPS origin: `*.fly.dev` + custom domains; shared IPv4 free,
  dedicated IPv4 $2/month.
- Secret manager: `fly secrets` (write-only, encrypted, staged to Machines).
- Automated restart: Machine restart policies and health checks.
- Independent backup export: volume snapshots + fork-volume, plus our
  `rm2:backup` over HTTPS.
- Regions: broadest of the three (includes `sjc`/`sea` US-West and `nrt`
  Tokyo).
- Cost (published 2026-07-26, Amsterdam list prices shown on the pricing
  page; US regions are within cents of these): shared-cpu-1x 1 GB
  $5.70/month ($3.19 at 512 MB); volume $0.15/GB-month (5 GB = $0.75);
  egress $0.02/GB North America; no base subscription. Estimated steady
  state ≈ $6.50-8.70/month including a dedicated IPv4.
- CLI/API automation: `flyctl` and the Machines API are the strongest
  automation surface of the three.
- Rollback: image-pinned releases; `fly deploy` a prior image.

### Candidate C: Railway (service + volume)

Sources: `docs.railway.com/reference/pricing/plans`,
`docs.railway.com/reference/regions`, `docs.railway.com/reference/volumes`
(all read 2026-07-26).

- Always-on: supported; sleeping is optional. Meets requirement 1.
- Persistent volume: POSIX volume follows the service region; "Replicas
  cannot be used with volumes" (platform-enforced single instance, good for
  requirement 3). However, the volumes reference does not document
  encryption at rest. Absence of a documented guarantee fails requirement 2
  as an auditable control: ADR-RM-002 requires us to point at a written
  platform statement, not an assumption.
- Stable HTTPS origin, secret manager (encrypted variables), automated
  restarts: all present.
- Independent backup export: "manual and automated backups" exist for
  volume services, but retention, export path, and plan gating are less
  precisely documented than Render's or Fly's.
- Regions: US-West (California), US-East (Virginia), EU-West (Amsterdam),
  Singapore.
- Cost (published 2026-07-26): Hobby plan $5/month including $5 usage;
  memory $10/GB-month, CPU $20/vCPU-month (usage-metered), volume
  $0.15/GB-month, egress $0.05/GB. Estimated steady state for a 512 MB
  footprint with low CPU duty cycle ≈ $8-13/month, with more variance than
  the fixed-price candidates because CPU is metered.
- CLI/API automation and rollbacks: present (CLI, API, deploy rollbacks).

## Decision (recommendation for Owner Gate B0)

- Recommended platform: **Render — Starter web service (512 MB) + 5 GB
  encrypted persistent disk, region Oregon (US-West)**.
- Runner-up: **Fly.io Machines + Volumes (region `sjc`)** — cheapest and the
  best CLI, adopted only if Render provisioning fails or Render pricing/
  terms change before Gate B1.
- Rejected: **Railway** — undocumented volume encryption at rest (fails the
  auditable-control bar for requirement 2), less precisely documented
  backup retention/export, and metered CPU pricing variance. Re-evaluate at
  RM-3 if documentation improves.
- Rejected: the scale-to-zero/ephemeral class and the self-managed class,
  for the reasons stated above.

### Why Render over Fly.io

1. Requirement 3 is the one whose violation silently corrupts data. Render
   makes a second writer impossible at the platform level; Fly merely makes
   it avoidable.
2. Documented durability posture. Fly's volume is explicitly pinned to the
   same physical host as the Machine, and Fly's own documentation tells
   single-machine users they are one hardware failure away from data loss
   and that daily snapshots (default 5-day retention) "may not have your
   latest data." Render's documentation does not publish its underlying
   disk architecture (no host-independence claim is made here), but it does
   commit to encrypted disks, encrypted automatic daily snapshots retained
   at least 7 days, and it carries no equivalent single-machine data-loss
   warning. On the written record available at decision time, Render's
   documented posture is stronger; the gap is hedged either way by our own
   `rm2:backup` off-platform exports.
3. The ~$1.75/month premium ($8.25 vs ~$6.50) buys both properties. Fly's
   broader region set (Tokyo) is not needed: the latency-critical peer is
   Vercel's `sfo` functions region, not the owner's browser.

### Region and data residency

**Oregon, USA (US-West).** Justification: the backend's only synchronous
client is the Vercel `portal-v2` BFF (functions in `sfo1`); the dominant
outbound dependencies (Anthropic, OpenAI-compatible gateways, Tavily, Brave,
EDGAR) are US-hosted. US-West minimizes the latency-critical legs. The owner
operates from a China/US context; owner-perceived latency is dominated by the
Vercel edge, not the backend region. `cninfo.com.cn` (China-hosted source) is
reachable from US regions today from the current deployment path; if its
latency or availability degrades materially, that is a provider-routing issue
for RM-3, not a region-selection error. Residency consequence: all backend
data at rest lives in the United States (see ADR-RM-002).

### Monthly cost ceiling

**US$30/month** for platform + monitoring combined, measured at the platform
invoice:

- Render steady state ≈ $8.25/month (Starter $7 + 5 GB disk $1.25, Hobby
  workspace $0, egress within the included 5 GB);
- headroom to Standard 2 GB ($25 + $1.25 = $26.25) stays inside the ceiling;
- external synthetic monitor: UptimeRobot Solo, $10/month monthly billing
  ($9/month annual) — the paid tier is required because UptimeRobot's free
  plan is licensed for personal, non-commercial use (source:
  `uptimerobot.com/pricing`, read 2026-07-26 UTC; re-verify at Gate B1).

Combined expected spend ≈ $18-19/month; ceiling $30/month. Provider (LLM/
search) spend is governed separately by the existing provider budgets and
the Gate C1 synthetic-traffic cap; it is not part of this ceiling. Breaching
the ceiling for two consecutive months is an owner-notification event under
ADR-RM-002.

### External synthetic monitor

**UptimeRobot (Solo plan)** — a SaaS monitor operating its own probe
network, satisfying the plan's independence requirement: it runs outside the
Mac, outside Vercel, outside Cloudflare, and outside Render. The GitHub
Actions workflow `rm2-synthetic-proof.yml` remains a supplemental auditable
proof runner only, never the sole availability monitor.

### Outage budget

- Availability target: 99.5% monthly for the backend origin (≈ 3.6 hours of
  allowed downtime per month), reflecting the accepted single-writer,
  single-instance RM-2 architecture.
- Deploy downtime of a few seconds per release (Render stops-then-starts
  services with disks) is inside the budget and must occur with zero
  in-flight jobs, per the RM-2 queue contract.
- Any single unplanned outage longer than 30 minutes, or external-monitor
  silence during an outage, triggers an incident record in the RM-2 ledger
  and owner notification under ADR-RM-002.
- If the measured availability falls below 99.5% for two consecutive
  months, RM-3's durable-queue and multi-instance work is re-prioritized.

## Consequences

- Provisioning (Gate B1) targets Render Oregon via `render.yaml` blueprint +
  API, with secrets entered only through the platform secret manager
  (Gate B2).
- The container contract in Task 4 must mount the disk at a fixed data root
  and refuse to start with a database path outside it.
- The single-instance property must additionally be asserted by our own
  startup guard (defense in depth), even though Render enforces it.
- Fly.io remains a documented, priced fallback so a platform failure during
  RM-2 does not reopen this ADR from scratch.
- Pricing figures above are re-checked at Gate B1; a >25% adverse change in
  any component reopens the cost-ceiling section only.
