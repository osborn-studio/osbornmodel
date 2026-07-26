# ADR-RM-003: Bounded SQLite Bridge for RM-2

- Status: Accepted at Gate B0 (2026-07-26); **single-writer precondition affected by the
  2026-07-26 Tencent pivot — see the coherence note below, now RESOLVED by the dated
  reconciliation section that follows it.**
- Date: 2026-07-26
- Deciders: Owner (Gate B0); drafted by RM-2 maker, independently reviewed by Codex
- Plan authority: `2026-07-26-osbornmodel-rm2-cloud-backend-deployment.md` (sha `027f2125`), Section 7 Step 3

> **Coherence note — Tencent pivot (2026-07-26T08:09Z, ADR-RM-001).** The bounded
> SQLite bridge, its ≤90-day expiry, machine-enforced CI gate, and `bridgeExpired`
> readiness field are all **unchanged**. One precondition changes: the platform chosen
> in ADR-RM-001 no longer **enforces** "exactly one writer" the way Render did (Render
> refused a second instance on a disk-attached service). On **Tencent Cloud CVM** the
> single-writer property is **operator-and-code-enforced** — one CVM, one CBS attach,
> one container, plus the RM-1 startup single-writer guard — not platform-enforced.
> This slightly raises the accidental-second-writer risk the bridge assumes away, and
> is the honest delta recorded in ADR-RM-001; it strengthens (does not weaken) the case
> for the ≤90-day RM-3 PostgreSQL exit. RM-3 target tightened to ~30 days per the pivot
> directive. All other bridge terms carry forward unchanged.

---

## RECONCILIATION — 2026-07-26 (Tencent pivot + Option A co-location)

This dated section **resolves** the coherence note above and adds the consequences of
**ADR-RM-004** (co-location on the DaoPortal production host). It **amends** the body
without rewriting it: where this section and the body disagree, **this section
governs**, and the body is retained so the Gate B0 approval and its reasoning remain
auditable.

### 1. BRIDGE EXPIRY — UNCHANGED

Stated first because it is the term most at risk of drifting: **nothing about the
bridge expiry changes.** The ≤90-day clock from Gate C0 cutover, the tracked
`bridge-expiry.json` and its computed `expiryDate`, the required CI check that warns
within 14 days and **FAILS** after expiry (blocking every merge through branch
protection), the `bridgeExpired: true` field on `/ready` with its UptimeRobot keyword
alert, the deliberate choice **not** to make production refuse to serve after T+90,
the single permitted renewal of at most 45 days under an explicit owner gate, and the
mandatory stop before a second renewal — **all unchanged and all still binding.**
`deploy.sh` surfaces `bridgeExpired: true` as a warning at every deploy.

The pivot directive's tightened **RM-3 target of ~30 days** stands, and co-location
strengthens the case for it (§3).

### 2. Single-writer enforcement: operator-enforced **on a shared host**

The progression, recorded honestly:

| | Render (superseded) | Tencent CVM, dedicated (ADR-RM-001) | **Tencent CVM, co-located (ADR-RM-004)** |
|---|---|---|---|
| Enforcement | **Platform** refuses a second instance on a disk-attached service | **Operator + code** | **Operator + code, on a host shared with another product** |
| Second-writer probability | Effectively zero | Low, discipline-dependent | **Higher** — two products, potentially two operators, one host |

The concrete enforcement layers that **do** exist under co-location, each with its
artifact:

1. **One CBS attach.** The dedicated data disk is attached to `ins-cyx2yhye` only;
   attaching it to any second instance is a **forbidden action**.
2. **One container.** Compose project pinned to `osbornmodel`, one service,
   `container_name: osbornmodel-research-backend`; every documented command carries
   `-p osbornmodel` (`deploy/tencent/docker-compose.yml`, runbook §H/§R).
3. **Code refuses an out-of-root database path.** `src/db-path-guard.ts` under
   `NODE_ENV=production` (unchanged, and now more load-bearing).
4. **Docker refuses to invent the data root.** `bind.create_host_path: false` means a
   missing CBS mount fails the deploy instead of creating a second, divergent database
   on the system disk.
5. **The deploy refuses a wrong or unattested mount.** `deploy.sh` verifies the mount
   point, that it is on a **different physical disk from `/`**, that it is ext4, and
   that the `disk-setup.sh` attestation marker's UUID matches the mounted filesystem.
6. **The RM-1 startup single-writer guard** (unchanged).

**New co-location-specific forbidden actions**, added to the body's §6 list:

- Bind-mounting `/var/lib/osbornmodel` into any DaoPortal container, or into any
  second OsbornModel container, for any reason including "read-only analysis".
- Running `rm2:inventory`, `rm2:backup`, or any ad-hoc `sqlite3` session against the
  **live** file from the host shell while the container is running, other than through
  the SQLite **online backup** path that `rm2:backup` already implements. Read-only
  analysis happens against backup copies (unchanged body rule), and on a shared host
  that rule now has a second reader who might not know it.
- Any host-wide Docker operation — `docker system prune`, `docker network prune`,
  `docker image prune -a`, bare `docker compose down`, `docker stop $(docker ps -q)` —
  which would hit DaoPortal as well.

### 3. Effect on the bridge recommendation itself

The body's counterfactual lists **"no enforced single-writer platform"** as one of
four conditions that would have made direct PostgreSQL the better RM-2 call. That
condition is now **partially true**: single-writer is enforced by discipline and code
on a host shared with another product.

Honest assessment: this **weakens** the bridge's margin without overturning the
decision. The other three conditions still point the same way — search parity is
pinned (`corpus-parity.json`, 17 trigram queries, sha256 `dad571e4…06cf93`), the data
is ~8 MB, and the ports landed in PR #31 are merged and CI-guarded. Reimplementing
FTS5 on `pg_trgm`/`pgroonga` inside RM-2's critical path would add more new risk to
the Mac-removal path than it removes. The correct response is not to reopen the bridge
decision but to **hold the RM-3 exit tight**: ~30 days, with "split the workloads"
added to RM-3's scope alongside PostgreSQL and the durable queue.

### 4. Backup and restore mechanism (body §3) — restated for Tencent + co-location

- Online backups via `rm2:backup` → **COS encrypted bucket**, on the ADR-RM-002
  retention schedule. Unchanged in mechanism; this is the **independent** backup path
  required by ADR-RM-004 mitigation 7, and it must not depend on any DaoPortal backup
  arrangement.
- Platform layer: "Render encrypted daily disk snapshots (≥7-day retention)" →
  **Tencent CBS snapshot policy bound to the dedicated OsbornModel data disk ONLY**,
  never to the shared system disk, with owner-controlled retention (7 days as
  specified in the runbook). See ADR-RM-002's reconciliation §7 — this makes the D3
  deletion promise stronger, not weaker.
- Every restore is still verified with `rm2:restore-verify` before being trusted.
  Unchanged.

### 5. Write-freeze cutover (body §4) and rollback boundary (body §5)

**Unchanged.** One move, under freeze, no dual-write, no reconciliation logic. The
ledger must still record the last Mac-authoritative write time, the first
cloud-authoritative write time, and the maximum lossless-rollback window. One
co-location addition: the rollback rehearsal must confirm that removing OsbornModel
leaves DaoPortal untouched — the runbook's §R sequence and §J impact checklist are the
evidence.

### 6. Unchanged by this reconciliation

Everything else: the bridge's scope and rationale, the RM-3 follow-up ownership, the
`JobStorage`/corpus port seams, the evidence base, the counterfactual analysis (as
qualified in §3), and the body's consequence that this ADR returns to the owner for
re-confirmation if no Gate C0 date exists by 2026-10-31.

---

## Context

RM-2's goal is to remove the Mac mini from the public production path, not to
modernize the data layer. Two ways to get there:

1. **Bounded SQLite bridge (recommended):** lift the existing
   `better-sqlite3` + WAL + FTS5 database onto the Render encrypted disk
   unchanged, behind the storage and corpus-search ports merged in PR #31,
   and replace it with PostgreSQL in RM-3 under an explicit expiry.
2. **Direct PostgreSQL now:** implement the `JobStorage` and corpus ports
   against managed PostgreSQL during RM-2 and migrate data at cutover.

Evidence in hand at decision time:

- The FTS5 trigram + CJK behavior is production-bound and now pinned:
  `docs/evidence/rm2/corpus-parity.json` fixes 17 trigram queries over a
  200-document EN/Simplified/Traditional/symbol fixture with byte-stable
  ordering (sha256 `dad571e4…06cf93`), proven identical before and after the
  PR #31 port refactor. PostgreSQL has no FTS5; reproducing this ranking and
  CJK trigram behavior needs `pg_trgm`/`pgroonga`-class work plus a fresh
  parity harness — a search-quality migration project in its own right.
- The data is trivial in volume: one ~8 MB WAL file (40 jobs, 218 sections,
  36 reports, 200 corpus docs). Copying, verifying, and restoring it is a
  seconds-long, fully rehearsed operation (`rm2:backup` /
  `rm2:restore-verify`, PR #30).
- The bridge is already bounded: since PR #31, business code types against
  the `JobStorage` port and the corpus port; the only raw-handle consumers
  are the two SQLite implementation files plus the RM-1 ABI gate. The
  replacement seam exists and is CI-guarded.
- The platform chosen in ADR-RM-001 (Render) enforces exactly one instance
  when a disk is attached, satisfying the single-writer precondition at the
  platform level.

## Decision (recommendation for Owner Gate B0)

Adopt the **bounded SQLite bridge** for RM-2, with these binding terms:

### 1. Bridge expiry

The bridge expires **90 days after the production cutover date (Gate C0
completion)**. Concretely: if cutover completes on date T, then by T+90 the
backend either runs on RM-3 PostgreSQL + durable queue, or the owner has
renewed the bridge under the constrained renewal rule below. Silent
continuation past T+90 is a policy breach.

Enforcement is machine-checked, not memorial:

- At cutover (Task 7), a tracked file
  `docs/evidence/rm2/bridge-expiry.json` is committed containing the
  cutover date and the computed `expiryDate` (T+90), alongside the cutover
  ledger row.
- Task 4's CI changes must add a bridge-expiry check to the required
  research-backend workflow: once `bridge-expiry.json` exists, any CI run
  whose date is within 14 days of `expiryDate` emits a prominent warning,
  and any run after `expiryDate` FAILS unless the file also contains a
  valid renewal block. Because these checks are required by branch
  protection, an expired bridge blocks every subsequent merge — the
  deadline physically interrupts work instead of relying on someone
  re-reading a ledger.
- The running production service cannot outlive the deadline silently:
  the expiry date is baked into the image (Task 4 container contract), and
  once it passes, `/ready` continues to return 200 (the deadline must not
  manufacture an outage) but includes an explicit `bridgeExpired: true`
  field. The external synthetic monitor (ADR-RM-001) is configured with a
  keyword assertion on that field, so an expired bridge raises continuous
  monitor alerts to the owner, around the clock, until resolved. The
  supplemental scheduled proof workflow fails on the same condition,
  producing a daily red run in GitHub.
- Deliberate design choice, recorded: production is NOT made to refuse to
  start or serve after T+90. Turning a modernization deadline into a
  self-inflicted outage would punish users to discipline the operator.
  Instead the breach is made impossible to ignore (continuous external
  alerts + daily failing scheduled run) and impossible to work around
  (required CI check blocks every merge), which together force the
  owner-gated renewal-or-migrate decision.

Constrained renewal: at most **one** renewal, of at most **45 days**,
requiring an explicit owner gate (a ledger row plus the signed renewal
block in `bridge-expiry.json` naming the reason and new date). A need for a
second renewal is a mandatory stop: RM-3 is re-planned with the owner
before any further production merges. Renewal is an exception path, not an
extension budget.

The RM-2 closure report (Task 9) must carry the live expiry date into the
RM-3 handoff as that program's opening deadline.

### 2. RM-3 follow-up owner

The owner (Osborn) owns the RM-3 PostgreSQL + durable-queue program, with
the RM-3 handoff document (Task 9 Step 5) as its charter. The RM-3 scope
inherited from this ADR: PostgreSQL migration behind the existing ports,
corpus-search parity harness against the pinned trigram evidence, durable
queue with leases/retries, and removal of the single-writer constraint.

### 3. Backup and restore mechanism

- Online backups via `rm2:backup` (SQLite online backup API, proven against
  an open writer in PR #30), pulled over authenticated HTTPS to
  owner-controlled encrypted storage on the ADR-RM-002 retention schedule.
- Platform layer: Render encrypted daily disk snapshots (≥7-day retention).
- Every restore is verified with `rm2:restore-verify` (independent open,
  integrity, schema inventory, row counts, logical digest) before being
  trusted.

### 4. Write-freeze cutover

Production data moves exactly once, under write freeze (Task 6/7): reject
new jobs with a typed maintenance response, drain to zero queued/running
jobs, checkpoint WAL, take the final online backup, restore into the cloud
volume, verify (integrity + schema + row counts + report digests + the
pinned corpus-parity suite), then switch `RESEARCH_BACKEND_URL`. No
dual-write, no merge, no reconciliation logic — the trivial data volume is
precisely what makes this clean, and the freeze is what keeps it trivial.

### 5. Rollback boundary

The Mac remains a lossless rollback target only until the first
cloud-authoritative write. After cloud writes begin, rollback to the Mac
either discards those writes or waits for a reverse freeze-and-copy; the
ledger must record the last Mac-authoritative write time, the first
cloud-authoritative write time, and the maximum lossless-rollback window
(Task 6 Step 5). The rollback rehearsal (Task 7 Step 5) is a no-write drill.

### 6. Horizontal writers: prohibited

At no point during the bridge's life may a second writable instance,
replica, "preview environment" with the production disk, or side process
open the production database read-write. Enforcement is layered: Render
refuses to scale a disk-attached service; the Task 4 container contract
refuses database paths outside the mounted data root; operational policy
forbids attaching the production disk to any second service. Read-only
analysis happens against backup copies, never the live file.

## Counterfactual: when direct PostgreSQL would have won

Direct PostgreSQL in RM-2 would have been the right call if any of these had
been true:

- **No pinned search-parity evidence** — if FTS5 behavior were unpinned,
  every migration would be equally risky and doing it once (straight to
  PostgreSQL) would avoid paying the parity cost twice.
- **Non-trivial data volume or write concurrency** — at tens of GB, or with
  multiple writers needed now, a second freeze-and-copy migration in RM-3
  would be expensive and the single-writer constraint intolerable, so the
  interim hop would be waste.
- **No enforced single-writer platform** — if the chosen platform could not
  guarantee one writable instance, SQLite-on-a-volume would be a corruption
  hazard rather than a bridge.
- **Ports not landed** — without PR #31's seams, "temporary" SQLite would be
  unbounded in practice, and forcing the port extraction plus PostgreSQL in
  one program would beat accreting more raw-handle coupling.

None hold. The evidence points the other way: parity is pinned and cheap to
re-verify, the data is ~8 MB, Render enforces one writer, and the ports are
merged and CI-guarded. Meanwhile the PostgreSQL path adds, inside RM-2's
critical path: FTS5→`pg_trgm`/`pgroonga` search reimplementation with CJK
ranking differences, a new managed-database dependency and its own
governance rows, connection/pool/retry behavior changes in the one component
we are trying not to change, and a second golden-output revalidation. That
is more new risk on the Mac-removal path, not less, for zero RM-2-visible
benefit. The bridge is therefore recommended not as a compromise but as the
lower-risk route, and no evidence was found during this ADR's research that
direct PostgreSQL reaches Mac-removal at equal or lower risk. The plan
proceeds to Task 4.

## Consequences

- Gate B0 approval binds the expiry mechanism: cutover ledger row computes
  T+90; Task 9 carries it into the RM-3 charter.
- RM-2 acceptance explicitly does not claim queue durability, horizontal
  scaling, or PostgreSQL readiness — those remain RM-3 obligations with a
  deadline attached.
- If cutover slips such that no Gate C0 date exists by 2026-10-31, this ADR
  returns to the owner for re-confirmation rather than aging silently.
