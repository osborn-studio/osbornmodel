# ADR-RM-001: Runtime Platform for the Cloud research-backend

- Status: **Active decision repointed to Tencent Cloud CVM (ap-singapore)** by
  owner directive 2026-07-26T08:09Z (RM-2 ledger row `rm2-B0-platform-pivot-tencent`,
  main `d777fea`). Awaiting **new Owner Gate B1** (concrete CVM/CBS/bandwidth/COS/SSM
  specs + priced monthly total). The prior Render/Oregon decision — which owner Gate
  B0 approved on 2026-07-26T03:47Z (main `8305249`, PR #32) — is **SUPERSEDED** and
  retained verbatim-in-substance in the audit appendix at the end of this file. It is
  not deleted: the B0 approval and its reasoning remain part of the record.
- Date: 2026-07-26 (Render decision); 2026-07-26 pivot (Tencent decision)
- Deciders: Owner (Gate B0 approved Render; Gate B1 pivot directive to Tencent);
  drafted by RM-2 maker, independently reviewed by Codex
- Plan authority: `2026-07-26-osbornmodel-rm2-cloud-backend-deployment.md`
  (sha `027f2125`), Section 7 Step 1
- Companion: **[ADR-RM-001-pricing-appendix.md](./ADR-RM-001-pricing-appendix.md)** —
  live ap-singapore pricing captured 2026-07-26, with the two cost scenarios and
  the US$30 ceiling verdicts referenced below.

> **Scope of this pivot PR:** documentation + read-only preflight + a live-pricing
> sheet only. **No Tencent resource is created, no account/billing action is taken,
> no secret is read/created/rotated, and no server is accessed** by this PR. This
> ADR records the target and stops at the new Owner Gate B1.

## Context

RM-2 must move the existing Node 22 `research-backend` off the Mac mini onto a
stable managed cloud origin without changing its runtime shape:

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

**Hard requirements from the plan (Section 7 Step 1) — UNCHANGED by the pivot.**
These are the same criteria used to evaluate Render; the pivot does not relax them:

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

## Decision (historical pre-implementation target; superseded)

**The original target was** Tencent Cloud CVM (Cloud Virtual Machine), region ap-singapore (Southeast
Asia · Singapore), running the existing container under Docker Compose behind a
Caddy/Nginx TLS reverse proxy, with a dedicated CBS SSD data disk, secrets in
Tencent Secrets Manager (SSM), image built by GitHub Actions and pulled from
TCR, backups to COS, and metrics/logs to Cloud Monitor + CLS.** External
availability monitoring was to remain on UptimeRobot. **This paragraph is retained
only as decision provenance; both the runtime and monitoring choices were superseded
by the amendments below.**

> **AMENDED 2026-07-26 (post-implementation).** Two parts of this decision were
> changed by the owner during execution and this ADR must be read with the
> amendments:
>
> 1. **Compute is Tencent Lighthouse (`lhins-hok407rj`), not CVM.** At Gate B1 the
>    owner chose to reuse the existing prepaid Lighthouse instance (2 vCPU / 8 GiB,
>    paid to 2027-07-13, US$0 marginal, 200 Mbps unlimited-traffic) rather than buy a
>    CVM. Consequential substitutions: a **LUKS file-backed encrypted volume** on the
>    system disk instead of a dedicated CBS disk; **host-local `docker build`** instead
>    of TCR; and secrets in a **root-owned file on the encrypted volume, mounted
>    read-only into the container** instead of SSM — chosen because Docker persists
>    `-e` values into container metadata on the unencrypted system disk, which would
>    have defeated the encrypted volume. Lighthouse can still reach VPC resources via
>    **CCN**, so the RM-3 PostgreSQL path is not blocked (see ADR-RM-004).
> 2. **UptimeRobot is NOT used.** The owner declined paid monitoring. The implemented
>    free stack is: **L1** Tencent Cloud Monitor for host metrics (explicitly NOT an
>    independent failure domain — it runs on the platform it watches); **L2** GitHub
>    Actions `rm2-availability`, probing `/ready` every 5 minutes from a hosted runner
>    and opening an owner-notifying GitHub incident on DOWN, then closing it on
>    RECOVERED; **L3** `rm2-synthetic-proof` for deep authenticated business
>    verification every 6 hours. Both L2 and L3 are outside Tencent and the retired
>    Mac path. Uptime Kuma on the same host was explicitly rejected — it would merely
>    be a second L1. The earlier Cloudflare Worker proposal was not deployed because
>    L2 now provides the independent check, alert delivery, and owner-visible state
>    without another credential-bearing runtime.

Why the pivot: owner directive. The owner operates from a China/US context, already
runs Tencent Cloud infrastructure in ap-singapore (candidate reuse host `ubuntu-z1Ze`),
and has chosen to consolidate the OsbornModel backend onto Tencent Cloud rather than
introduce Render as a new vendor relationship. Scope is **OsbornModel only** — PA,
Hub, and osstack do **not** migrate here.

### Component mapping (RM-2 architecture → Tencent Cloud)

| RM-2 component | Tencent Cloud realization | Notes / requirement served |
|---|---|---|
| Always-on Node 22 web service | **Single CVM** (Standard S-series, ap-singapore), Docker Compose, `restart: unless-stopped` | Req 1: a VM never scales to zero |
| Encrypted persistent POSIX volume | **CBS SSD dedicated data disk** (multi-replica block storage), mounted at `/var/lib/osbornmodel` | Req 2: CBS is encrypted-at-rest block storage; SQLite WAL lives on a real POSIX filesystem |
| Docker image build/registry | **GitHub Actions → TCR** (Tencent Container Registry); CVM pulls the pinned image | Req 10: CLI/API automation; no source-time secrets in the image |
| Secret manager | **Tencent Secrets Manager (SSM)** — never in image or plain config | Req 5: secrets injected at runtime, not baked in |
| Stable HTTPS origin | **CVM + EIP (Elastic IP)** + Caddy/Nginx managed TLS, domain **`research-api.osbornmodel.com`** | Req 4: stable public HTTPS endpoint |
| Metrics / logs | **Cloud Monitor** (metrics/alarms) + **CLS** (Cloud Log Service) | Observability; supports the outage budget below |
| Snapshots / backup export | **CBS snapshot** (platform layer) + **SQLite online backup (`rm2:backup`) → COS** (encrypted bucket) | Req 7: two independent export paths off the live disk |
| External availability monitor | ~~UptimeRobot~~ → **AMENDED 2026-08-02: GitHub Actions availability (5-minute probe + owner-notifying incidents) and synthetic proof (deep, authenticated) + Tencent Cloud Monitor (host metrics only, NOT independent)** | Independence, alert delivery, and owner-visible status without paid monitoring; see the amendment above |

### Why CVM, not TKE (Kubernetes) or SCF (serverless)

- **Rejected: TKE / Kubernetes (too heavy for the workload).** The backend is a
  single always-on process with a single writer and one ~8 MB SQLite file. A
  Kubernetes control plane, node pool, ingress controller, and CSI-attached
  volumes add a large operational and cost surface with no benefit: we explicitly
  do **not** want horizontal scaling (it would create multiple SQLite writers,
  violating requirement 3). TKE optimizes for exactly the property RM-2 forbids.
  Revisit only in RM-3 once PostgreSQL + a durable queue remove the single-writer
  constraint.
- **Rejected: SCF / serverless (long jobs + persistent-disk SQLite).** SCF is
  request-scoped and time-limited, with an ephemeral filesystem; it fails
  requirement 1 (scale-to-zero) and requirement 2 (no durable POSIX volume for
  `better-sqlite3` WAL). Research/diligence jobs run for minutes with an in-process
  queue — the opposite of a short stateless function. Same class rejection that
  removed Vercel Functions, Cloudflare Workers, AWS Lambda, and Cloud Run from the
  original evaluation (retained in the appendix).
- **Chosen: a single CVM** is the smallest managed primitive that satisfies all 11
  hard requirements: an always-on Linux VM with an encrypted CBS block volume, a
  managed secret store (SSM), a stable public endpoint (EIP + domain + TLS), and
  full CLI/API automation (`tccli`, TCR, Compose), at a price that fits the US$30
  ceiling for the 2C2G tier.

### Class rejections carried over (unchanged)

The scale-to-zero / ephemeral-storage class (Vercel Functions, Cloudflare Workers,
AWS Lambda, Google Cloud Run, AWS App Runner) and the self-managed-without-managed-
secrets class (Hetzner+Coolify) remain rejected for the same requirement failures
recorded in the appendix. Tencent CVM differs from the Hetzner rejection because it
**does** provide a managed secret store (SSM), managed block storage with snapshots
(CBS), a managed registry (TCR), and managed logging/monitoring (CLS/Cloud Monitor)
— it is not "the Mac-mini burden in different clothing."

### How Tencent CVM meets each hard requirement

| # | Requirement | Tencent CVM posture |
|---|---|---|
| 1 | Always-on, no scale-to-zero | A CVM runs continuously; Compose `restart: unless-stopped`. Met. |
| 2 | Encrypted persistent POSIX volume | CBS SSD data disk, encrypted at rest, mounted at `/var/lib/osbornmodel`; multi-replica durability within the AZ. Met. |
| 3 | Exactly one writable instance | **Operator-enforced, not platform-enforced** — see the honest delta below. A single CVM with a single CBS attach, plus our RM-1 startup single-writer guard, plus a single-instance Compose file. Met by discipline + code, not by the platform refusing a second writer. |
| 4 | Stable HTTPS origin | EIP + `research-api.osbornmodel.com` + Caddy/Nginx managed TLS. Met. |
| 5 | Secret manager | SSM; values injected at runtime, never in the image or a plaintext file. Met. |
| 6 | Automated restart | Compose restart policy + Cloud Monitor alarm; systemd or Compose supervises the container. Met. |
| 7 | Independent backup export | `rm2:backup` (SQLite online backup) → COS encrypted bucket, plus CBS snapshots. Two off-disk paths. Met. |
| 8 | Region & residency | ap-singapore; all data at rest in Singapore (see ADR-RM-002 residency note, now Singapore not US). Met. |
| 9 | Egress & monthly total cost | Priced in the appendix; 2C2G scenario under US$30, 2C4G over on flexible billing (stop rule below). Met with a ceiling. |
| 10 | CLI/API automation | `tccli` + TCR + Compose + GitHub Actions. Met. |
| 11 | Rollback | Image-pinned pull from TCR (redeploy a prior tag); Vercel origin rollback to the Mac; CBS snapshot restore. Met. |

### Honest delta from the Render decision: single-writer is no longer platform-enforced

The single strongest reason the superseded ADR chose Render over Fly.io was that
Render **makes a second SQLite writer impossible at the platform level** ("You can't
scale a service to multiple instances if it has a disk attached"). **A plain CVM does
not give us that.** Nothing in Tencent CVM prevents an operator from attaching the
CBS disk to a second instance or running a second container against the same file.
Requirement 3 therefore moves from *platform-enforced* to *operator-and-code-enforced*:

- exactly one CVM, one CBS attach, one container in the Compose file;
- the RM-1 startup single-writer guard (already merged) refuses to start a second
  writer against the same database;
- runbook and CI language that treats "attach the data disk elsewhere" as a
  forbidden action.

This is a **real reduction in safety margin** versus Render and is recorded here so
Gate B1 is an informed decision. It is mitigated, not eliminated. RM-3 (PostgreSQL +
durable queue) removes the single-writer constraint entirely and is the proper fix.

### Region and data residency

**ap-singapore (Southeast Asia · Singapore).** Justification: owner directive plus a
sensible fit — the owner operates from a China/US context and Singapore is a
low-latency, politically-neutral hub reachable from both mainland China and the US;
Tencent's ap-singapore is a mature region with the full product set used here (CVM
S-series, CBS SSD, EIP, COS, SSM, CLS). Residency consequence: **all backend data at
rest now lives in Singapore, not the United States** — this changes the residency
statement in ADR-RM-002 (see the coherence note there). The latency-critical peer is
still the Vercel `portal-v2` BFF; Vercel serves the backend contract from its
functions region and the added Singapore↔US leg is on the low-traffic
backend-to-BFF hop, acceptable for RM-2. `cninfo.com.cn` (China-hosted source) is
plausibly *closer* from Singapore than from US-West; net provider-routing effect is
neutral-to-positive and is an RM-3 concern if it degrades.

### DECISION POINT — reuse existing `ubuntu-z1Ze` vs provision a new CVM

The owner flagged an existing ap-singapore server, **`ubuntu-z1Ze`**, as a possible
reuse candidate. Reuse is **likely the cheaper path** (the reuse cost scenario in the
appendix is ~US$8/month incremental vs ~US$21-25/month for a new 2C2G CVM), **but only
if it does not co-locate the single-writer SQLite backend with a conflicting workload.**
This decision is deferred to the read-only preflight (`tencent-preflight.sh`) and Owner
Gate B1. Reuse is authorized **only** if every item below is verified:

**Reuse verification checklist (all must be YES to reuse):**

1. **Is it a Tencent Cloud CVM?** `DescribeInstances` returns `ubuntu-z1Ze` as a CVM
   in ap-singapore (not a bare-metal/other-provider box, not a different region).
2. **Specs sufficient?** vCPU/RAM meet at least the 2C2G floor with headroom for the
   existing workload plus the backend (FTS5 rebuilds are the memory spike). If the
   instance is 2C2G total and already busy, it is **not** sufficient — provision new.
3. **Current workloads inventoried?** What already runs on it (ports, containers,
   services)? A conflicting workload = one that (a) competes for the same port range,
   (b) needs its own always-on memory headroom, or (c) has a different security/
   residency posture than the OsbornModel data classes (ADR-RM-002).
4. **Can a single-writer SQLite + dedicated CBS mount be isolated?** A **new dedicated
   CBS data disk** mounted at `/var/lib/osbornmodel`, owned by the backend container
   only, not shared with any other workload; the backend runs as its own container/
   user; no other process writes that disk.
5. **Is Docker / Compose present (or installable without disrupting the existing
   workload)?** Reuse must not force a disruptive host reconfiguration.
6. **Is SSH restricted?** Security group allows 443 to the world and SSH only from a
   fixed owner IP; no broad 22/0.0.0.0/0. If reuse would require loosening this, that
   is a reason to provision new instead.

**How each item is verified (the read-only preflight cannot answer all of them):**

- **API-discoverable by `tencent-preflight.sh` (read-only Describe\* calls):** items 1
  (`DescribeInstances`), 2 (`DescribeInstances` + `DescribeInstanceTypeConfigs`), and 6
  (`DescribeSecurityGroups` → `DescribeSecurityGroupPolicies` for the actual 443/22
  ingress rules).
- **Owner on-host inspection required (NOT visible to a control-plane Describe call):**
  items 3 (running processes/ports/containers), 4 (mount isolation), and 5 (Docker/
  Compose presence). These need the owner to look **inside** `ubuntu-z1Ze` (via the
  Tencent console VNC / the owner's own SSH session), which is **out of scope for this
  preflight** (the preflight does not SSH anywhere). The owner performs these three at
  Gate B1 before deciding reuse.

**Decision rule:** if all six are YES → reuse `ubuntu-z1Ze` with a new dedicated CBS
disk (cheapest, appendix "reuse" scenario). If any is NO → provision a **new** CVM
(appendix "new CVM" scenario). The preflight script only *reads* the API inventory (and
prints the on-host checks for the owner); it creates nothing and SSHes nowhere. Owner
makes the call at Gate B1.

### Recommended CVM spec candidates

Priced live in the appendix (ap-singapore, 2026-07-26). Recommendation ranks **2C2G
first**:

- **2C2G — Standard S5.MEDIUM2 (recommended for a new CVM).** The backend is a single
  Node process with an ~8 MB database and concurrency-3 in-process queue; steady-state
  memory is small. 2 GB covers Node + the container + occasional FTS5 index rebuilds
  for a 200-document corpus. **Fits the US$30 all-in ceiling only with annual prepay**
  (S5, ~$29/mo) **or on the cheaper SA2 (AMD) 2C2G** on subscription (~$26-27/mo); a new
  S5 2C2G on monthly/PAYG billing is **over** the ceiling once monitoring is counted
  (see the appendix). Default recommendation **if not reusing `ubuntu-z1Ze`**.
  - Reasoning for/against: cheapest tier that clears the floor; risk is that a large
    future corpus rebuild pressures 2 GB. Mitigation: the corpus is 200 docs today
    and RM-3 moves search to PostgreSQL; if 2 GB proves tight in the shadow phase,
    resize to 2C4G is a live, non-destructive CVM operation (but 2C4G breaches the
    ceiling — see below).
- **2C4G — Standard S5.MEDIUM4 (headroom option, over ceiling).** Doubles RAM for FTS5
  rebuild comfort. **Over the US$30 all-in ceiling in every billing mode and every CPU
  family** (S5 or SA2) once the CBS + SSM + CLS + EIP stack and UptimeRobot are counted
  (~$33-53/mo; see the appendix). Choosing any 2C4G therefore **triggers the
  cost-ceiling STOP rule** and requires explicit owner re-approval at Gate B1. If 4 GB
  is genuinely needed, the owner must either raise the ceiling or accept reuse of
  `ubuntu-z1Ze` (whose existing spec may already provide the RAM).

CPU family note: Standard **S5** (Intel) is the mainstream current-gen line and the
priced recommendation. Standard **SA2** (AMD) is materially cheaper in ap-singapore
(≈$12/mo monthly-list at 2C2G vs S5's $17.5) and is a valid cost-down alternative if
availability permits; it is recorded in the appendix but S5 is recommended for
maturity/availability. Final family/spec is an owner choice at Gate B1.

### Monthly cost ceiling and STOP rule (historical unbuilt CVM proposal)

**US$30/month** for Tencent platform + external monitoring combined, measured at the
Tencent invoice **plus UptimeRobot**. This ceiling is **unchanged** from the Render
decision. All-in figures below **include UptimeRobot ($9/mo)** and a $1/mo KMS
contingency, because the ceiling is defined as platform + monitoring together:

- **Reuse `ubuntu-z1Ze` scenario** (dedicated CBS + EIP + COS + SSM + CLS + monitor,
  no new CVM line): ~**US$18/month** all-in. **UNDER US$30.** ✅ (clear cheapest path)
- **New CVM 2C2G scenario** (full stack + monitor): **UNDER US$30 only with annual
  prepay** (~$29/mo all-in, S5) or on the cheaper **SA2 (AMD) 2C2G** on subscription
  (~$26-27/mo); **OVER US$30 on S5 monthly/PAYG billing** (~$31-35/mo). ⚠️ so a new S5
  2C2G on flexible billing **triggers the STOP rule**.
- **New CVM 2C4G scenario** (full stack + monitor): **OVER US$30 in every billing mode
  and every CPU family** (~$33-53/mo). ❌ 4 GB RAM does not fit under the ceiling with
  a new CVM.
- External monitor: **UptimeRobot** Solo $9/mo (unchanged; part of this ceiling).

Exact line items, sources, dates, and the full scenario tables are in the pricing
appendix. **The earlier informal "2C2G under $30 in every mode" reading was corrected
once UptimeRobot was counted in the ceiling — see the appendix.**

**STOP rule (binding):** if the priced monthly total for the chosen configuration
exceeds US$30/month, **STOP and obtain explicit owner re-approval before provisioning.**
Do not silently absorb the overage. The 2C4G tier and any long-commit prepay decision
are exactly such cases. A >25% adverse change in any priced component after Gate B1
reopens the cost-ceiling section only. Breaching the ceiling for two consecutive
months after cutover is an owner-notification event under ADR-RM-002.

### External synthetic monitor (implemented)

**GitHub Actions** provides both implemented external layers. The spend-free
`rm2-availability.yml` workflow probes the fixed production `/ready` contract every
five minutes and manages a labeled, owner-visible DOWN/RECOVERED incident. The
credentialed `rm2-synthetic-proof.yml` workflow runs the broader business-contract
suite every six hours. GitHub-hosted runners are outside the Mac, Vercel, and Tencent
Cloud failure domains. Tencent Cloud Monitor remains host telemetry only. UptimeRobot
and the proposed Cloudflare Worker were not deployed.

### Outage budget

- Availability target: 99.5% monthly for the backend origin (≈ 3.6 hours of allowed
  downtime per month), reflecting the accepted single-writer, single-instance RM-2
  architecture.
- Redeploy downtime (pull new TCR image, `docker compose up -d`) is a few seconds and
  must occur with zero in-flight jobs, per the RM-2 queue contract.
- Any single unplanned outage longer than 30 minutes, or external-monitor silence
  during an outage, triggers an incident record in the RM-2 ledger and owner
  notification under ADR-RM-002.
- If measured availability falls below 99.5% for two consecutive months, RM-3's
  durable-queue and multi-instance work is re-prioritized.

## Consequences

- Provisioning (**new Owner Gate B1**) targets a Tencent CVM in ap-singapore via
  `tccli` + TCR + Docker Compose, with the reuse-vs-new decision resolved by the
  read-only preflight and owner judgment; secrets enter only through SSM (Gate B2).
- The container contract in Task 4 must mount the CBS disk at `/var/lib/osbornmodel`
  and refuse to start with a database path outside it — **unchanged and now more
  important**, because the platform no longer enforces the single-writer property.
- The single-writer property must be asserted by our own startup guard and by
  operational discipline (one CVM, one CBS attach, one container), since Tencent CVM
  does **not** enforce it the way Render did. This delta is recorded above.
- The Render/Oregon path (and its Fly.io fallback) is superseded; the superseded
  material is retained in the appendix so the B0 approval and its reasoning are not
  lost. Render B1/B2 are void.
- Pricing figures are re-checked at Gate B1; the STOP rule and >25%-adverse-change
  rule apply as stated.
- ADR-RM-002 (residency now Singapore, platform trust dependency now Tencent) and
  ADR-RM-003 (single-writer precondition now operator-enforced, not platform-enforced)
  carry coherence notes pointing back to this pivot; they are otherwise reconciled in
  a later PR, not silently rewritten here.

---

## SUPERSEDED (2026-07-26): Render/Oregon decision — retained for audit

> The following was the ADR-RM-001 decision that **Owner Gate B0 approved** on
> 2026-07-26T03:47Z (main `8305249`, PR #32). It was **superseded the same day** by
> the owner's directive to pivot to Tencent Cloud CVM ap-singapore (main `d777fea`,
> 2026-07-26T08:09Z). It is preserved here — not deleted — so the approved decision,
> its candidate evaluation, and its reasoning remain auditable. Render Gates B1/B2 are
> **void**. Do not act on anything in this section; it is history.

**Approved recommendation (now void):** Render — Starter web service (512 MB) + 5 GB
encrypted persistent disk, region Oregon (US-West). Runner-up: Fly.io Machines +
Volumes (`sjc`). Rejected: Railway (undocumented volume encryption-at-rest).

**Candidates evaluated (from official docs read 2026-07-26 UTC):**

- **Render (chosen, now void):** always-on paid instances; encrypted persistent POSIX
  disk ("All disks are encrypted at rest, and so are their automatic daily
  snapshots"); **single-writer platform-enforced** ("You can't scale a service to
  multiple instances if it has a disk attached"); `*.onrender.com` + custom domain TLS;
  encrypted env vars/secret files; health-check restarts; daily disk snapshots
  (≥7-day) + SCP + `rm2:backup`; regions incl. Oregon and Singapore; Starter 512 MB
  $7/mo + disk $0.25/GB-mo (5 GB = $1.25) ≈ $8.25/mo steady state; `render.yaml` IaC +
  REST API + CLI; one-click/API rollback. Sources: `render.com/docs/disks`,
  `render.com/docs/regions`, `render.com/pricing`, Render's July-2026 cost article.
- **Fly.io (runner-up, now void):** always-on Machines; encrypted volumes but the
  volume is pinned to the same host as the Machine and Fly's own docs warn a single
  machine+volume is one hardware failure from data loss; single-writer only
  operator-enforced; `flyctl`/Machines API strongest automation; ≈$6.50-8.70/mo incl.
  dedicated IPv4. Sources: `fly.io/docs/about/pricing/`, `.../volumes/overview/`,
  `.../machines/.../machine-sizing/`.
- **Railway (rejected):** volume single-instance enforced but **encryption-at-rest not
  documented** (fails the auditable-control bar for requirement 2); metered-CPU price
  variance. Sources: `docs.railway.com/reference/{pricing/plans,regions,volumes}`.
- **Class rejections (still apply under Tencent):** Vercel Functions (req 1,2),
  Cloudflare Workers (req 2), AWS Lambda (req 1-3), Google Cloud Run (req 2-3), AWS
  App Runner (req 2); Hetzner+Coolify self-managed (no managed secret store).

**Superseded region/residency:** Oregon, USA (US-West); all backend data at rest in
the United States. *(Now ap-singapore / Singapore under the active decision.)*

**Superseded cost ceiling:** US$30/mo platform + monitoring; Render steady state
≈$8.25/mo, headroom to Standard 2 GB ($26.25) inside the ceiling; UptimeRobot Solo
$10/mo. *(Ceiling US$30 unchanged; line items replaced by the Tencent pricing
appendix.)*

**Superseded consequence — single-writer:** Render made a second writer impossible at
the platform level. This is the property the Tencent CVM decision explicitly **loses**
and compensates for with operator discipline + the startup guard (see the honest-delta
section above).
