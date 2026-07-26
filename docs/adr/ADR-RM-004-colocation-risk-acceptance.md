# ADR-RM-004: Co-location of the research-backend on the DaoPortal production host

- Status: **SUPERSEDED 2026-07-26, before any provisioning.** Accepted at the revised
  Owner Gate B1 as Option A, then superseded the same day by ledger row
  `rm2-CORRECTION-z1Ze-is-a-real-separate-lighthouse-server` (main `eb89b13`) — see
  the supersession note below. Nothing was provisioned and nothing was billed.

> **SUPERSESSION NOTE (2026-07-26).** The preflight underpinning this ADR queried only
> `cvm DescribeInstances`. Tencent **Lighthouse** is a separate product line invisible
> to CVM APIs, so the finding that "`ubuntu-z1Ze` does not exist as an instance" was an
> agent error. `Ubuntu-z1Ze` = **`lhins-hok407rj`** is a real, independent server
> (2 vCPU / 1.9 GiB, 40 GB CLOUD_SSD, Ubuntu 24.04, prepaid to 2027-07-13, already
> running Docker + Compose + nginx with only a lightweight loopback-bound monitor).
> Deploying there is strictly better than co-locating on DaoPortal production, so
> **the decision in §2 no longer stands** and **the amendment to ADR-RM-001 in §7 is
> withdrawn** — ADR-RM-001's dedicated-instance assumption and reuse-checklist item 3
> are **restored to full force**, and z1Ze must be evaluated against that checklist on
> its own merits before anything is deployed to it.
>
> **What survives.** The risk framework here is not wasted: z1Ze is *also* a shared
> host (it runs `work-monitor`), so §3's blast-radius analysis, §4's mitigation
> pattern, §5's compensating controls for co-resident client-confidential data, and
> residual risks R4 (root-account `tccli` key), R8 (second-writer), R9 (secrets in
> container metadata) and R10 (disk/IO) all transfer. Three items change materially on
> z1Ze: the memory limit (1.9 GiB total makes 2 GiB impossible), the encrypted-volume
> mitigation (**no CBS data disk exists** — ADR-RM-002's encryption-at-rest requirement
> becomes an open question needing a Lighthouse data disk, file-level encryption, or a
> documented amendment), and R1 (its 40 GB system disk, not DaoPortal's 80 GB).
>
> A successor ADR should be written **for z1Ze**, reusing this structure. This one is
> retained as the record of a decision that was made and then correctly reversed.
- Date: 2026-07-26
- Deciders: Owner (revised Gate B1); drafted by the RM-2 maker, independently reviewed
  by Codex
- Ledger: `rm2-preflight-findings-B1-premise-broken` (main `c2c853a`),
  `rm2-gate-B1-revised-option-A` (main `feb6619`), refinements at `e63b652`
- Relates to: **ADR-RM-001** (amended — see §7), **ADR-RM-002** (data governance),
  **ADR-RM-003** (bounded SQLite bridge)
- Artifacts bound by this decision: `deploy/tencent/docker-compose.yml`,
  `deploy/tencent/Caddyfile.osbornmodel-snippet`,
  `deploy/tencent/nginx-osbornmodel.conf`, `deploy/tencent/deploy.sh`,
  `deploy/tencent/disk-setup.sh`,
  `docs/runbooks/research-backend-colocation-deploy.md`

## 1. Context — the preflight broke the premise

Gate B1 originally approved **reuse of an ap-singapore server called `ubuntu-z1Ze`**
on the assumption that it was a spare or lightly-used box (ledger `c1935a6`). A
read-only `tccli` preflight (Describe\* calls only; nothing created, nothing billed)
found that assumption false:

- ap-singapore contains **exactly one** instance, and seven other regions contain
  none: **`daoportal-prod-sg`** (`ins-cyx2yhye`), SA9.LARGE8 = **4 vCPU / 8 GiB**,
  Ubuntu 24.04, created 2026-07-25, POSTPAID_BY_HOUR, system disk CLOUD_BSSD **80 GB
  UNENCRYPTED**, **no data disk**, security group `sg-8vvmtet2` = 22/tcp from
  `144.229.28.164/32` plus 80/tcp and 443/tcp from `0.0.0.0/0`, 10 Mbps
  traffic-postpaid.
- There is **no instance named `ubuntu-z1Ze`**; that string is almost certainly the OS
  hostname of this same box.
- Therefore ADR-RM-001's reuse-checklist **item 3** ("current workloads
  non-conflicting") **fails on its face**: the candidate is **another product's
  production host**, and 80/443 are already owned by DaoPortal's reverse proxy.

B1 was re-opened with two options: **(A)** co-locate on `daoportal-prod-sg` with
isolation mitigations, or **(B)** provision a dedicated CVM (~US$26-29/mo all-in,
tight against the ceiling). **The owner chose A.**

## 2. Decision

**Deploy the OsbornModel `research-backend` as a second, strictly isolated container
on `daoportal-prod-sg` (`ins-cyx2yhye`, ap-singapore-2), accepting shared fate with
DaoPortal production in exchange for ≈US$6/mo marginal cost and the fastest removal of
the Mac mini from the production path.**

The mitigations in §4 are **binding on the deployment**, not aspirational. Each one
names its enforcement point. The ~90-day SQLite-bridge window (ADR-RM-003) is also the
window in which RM-3 can split the workloads (§6).

## 3. The risks being accepted

### 3.1 Shared fate

One host now carries two products. A host-level event — kernel panic, `reboot`, CVM
migration, disk-full, host OOM, network/security-group change, Tencent-side
maintenance — takes **both** down. Neither product's availability can exceed the
host's. ADR-RM-001's 99.5% monthly target for OsbornModel now depends on an
availability budget the OsbornModel program does not control.

### 3.2 Blast radius, in both directions

- **OsbornModel → DaoPortal:** a memory leak, fork storm, log flood, port conflict, or
  a botched reverse-proxy reload could break a live product that has nothing to do
  with this program. This is the direction that matters most, because DaoPortal's
  users never consented to OsbornModel's risk.
- **DaoPortal → OsbornModel:** a DaoPortal incident, or maintenance by whoever
  operates it, can restart the host, exhaust the shared 80 GB system disk, or change
  the proxy config underneath us.

### 3.3 Confidentiality (ADR-RM-002 D3)

Client-confidential research inputs and the reports that embed them become
**co-resident with another product's runtime**. ADR-RM-002 assumed a dedicated
service boundary; it now shares a kernel, a Docker daemon, a root account, a reverse
proxy, and an operator with DaoPortal. Compensating controls are in §5.

### 3.4 Weakened single-writer story (ADR-RM-003)

ADR-RM-001 already recorded that Tencent CVM makes single-writer
*operator-enforced* rather than *platform-enforced*. Co-location adds a second product
and potentially a second operator to the same host, which raises — not lowers — the
probability of an accidental second writer against the SQLite file.

## 4. Binding mitigations (each with its enforcement point)

| # | Mitigation | Enforcement point |
|---|---|---|
| 1 | **Dedicated, ENCRYPTED CBS data disk mounted at `/var/lib/osbornmodel`** — never the shared unencrypted 80 GB system disk | `disk-setup.sh` (refuses the system disk, refuses a device with existing content, writes a UUID attestation marker) · `deploy.sh` step 3 (mount point + different-physical-disk + marker-UUID + ext4 + ownership gates) · `docker-compose.yml` `bind.create_host_path: false` (Docker will NOT create the path on the system disk if the CBS mount is absent) · `src/db-path-guard.ts` (production DB path must resolve inside `DATA_ROOT`) |
| 2 | **Dedicated Docker network** `osbornmodel_net`, isolated from DaoPortal's networks | `docker-compose.yml` · `deploy.sh` step 10 asserts the container is attached to exactly that network · runbook §J row 10 asserts no subnet overlap with the VPC or DaoPortal |
| 3 | **Explicit CPU/memory/PID limits** — 1.5 CPU, 2 GiB, 256 pids, on a 4C8G host, leaving ≥2.5 CPU and ≥6 GiB for DaoPortal and the host | `docker-compose.yml` `deploy.resources.limits` · `deploy.sh` step 10 **reads the limits back out of `docker inspect` and fails if any is unlimited** (a silently-ignored limit is worse than none) · `oom_score_adj: 500` makes the kernel prefer to kill OsbornModel over DaoPortal under host memory pressure |
| 4 | **Separate reverse-proxy site block** for `research-api.osbornmodel.com` with its **own** ACME certificate, added alongside DaoPortal's config and never replacing it | `Caddyfile.osbornmodel-snippet` / `nginx-osbornmodel.conf` (one file + one import/include line) · runbook §G: `caddy validate` / `nginx -t` **before** reload, `reload` never `restart`, config backup taken first, DaoPortal re-probed within 60s with an immediate documented revert |
| 5 | **Port 8990 never publicly exposed** | `docker-compose.yml` publishes `127.0.0.1:8990:8990` — the host-IP prefix makes Docker's DNAT rule loopback-scoped, which matters because Docker's published-port rules traverse `nat/DOCKER` **before** host firewalls such as ufw · security group `sg-8vvmtet2` has no 8990 rule and must not gain one · `deploy.sh` step 10 asserts the published host IP is `127.0.0.1` **and** that no non-loopback listener exists on 8990 |
| 6 | **DaoPortal configuration untouched** | Compose project name pinned to `osbornmodel`; every documented command carries `-p osbornmodel`; `docker system/network/image prune` and bare `docker compose down` are **forbidden** (runbook §R) · `deploy.sh` compares the set of other running containers before and after, and **auto-withdraws** OsbornModel if DaoPortal's probe degrades |
| 7 | **Independent backup path** — `rm2:backup` (SQLite online backup) → COS, plus a CBS snapshot policy bound to **this disk only** | ADR-RM-003 §3 · runbook §A lines 2-3 · `research-backend-cloud-restore.md` |
| 8 | **Bounded writable storage on the shared system disk** — 10 MB × 3 container logs, rotated proxy logs, **`read_only: true` root filesystem** plus a 64 MiB tmpfs `/tmp`, and a free-space gate **before** any image pull (≥5 GiB) with a 2 GiB hard floor afterwards | `docker-compose.yml` `logging` / `read_only` / `tmpfs` · proxy snippets · `deploy.sh` steps 6 and 12 (the post-deploy floor is a hard failure that triggers withdrawal, not a warning). Filling the **shared** 80 GB system disk is a DaoPortal-outage vector, and log rotation alone does not bound it |
| 10 | **The deploy is transactional** — no half-applied state on a production host | `deploy.sh` arms a withdrawal trap immediately after `compose up`: any subsequent failure (limits, read-only rootfs, binding, network, mount, readiness, health, auth guard, container-set change, DaoPortal degradation, disk floor) rolls back to the **previously deployed image**, or removes the stack entirely if there was none, saves container logs to a root-only tmpfs file, and re-probes DaoPortal. `--daoportal-probe` is **required**; skipping the impact proof takes a deliberate `--no-daoportal-probe` |
| 9 | **`nofail` on the data-disk fstab entry** | `disk-setup.sh`. If the CBS disk ever fails to appear, the host still boots and DaoPortal still serves; only OsbornModel refuses to start. The asymmetry is deliberate |

## 5. Compensating controls for ADR-RM-002 (client-confidential data, co-resident)

ADR-RM-002's "no new human access" rule and its D3 handling are **unchanged in
intent**; co-location changes the technical boundary they rest on. The compensating
controls, stated honestly:

- **All D1-D4 data at rest lives only on the dedicated ENCRYPTED CBS disk**, never on
  the shared unencrypted system disk. Three independent refusals stand between "CBS
  missing" and "client data on unencrypted storage" (mitigation 1).
- **Filesystem ownership** `1000:1000`, mode `0750`: no unprivileged host account
  other than the container's uid can read the data root.
- **No new human gains standing access.** The host has one human operator — the owner
  — who already had access to both products. Co-location does **not** add a person;
  it adds a *machine* boundary crossing. If DaoPortal ever gains a second human
  operator, that person would gain root-equivalent reach over OsbornModel's data, and
  **that event reopens this ADR** (§6).
- **Honest limit:** anyone with root on this host — including any process that escapes
  a DaoPortal container — can read the OsbornModel data root. RM-2 adds **no
  application-level encryption** (ADR-RM-002 states this). Co-location therefore
  materially widens the set of software whose compromise exposes D3, from "the
  OsbornModel container" to "the OsbornModel container **or** anything on this host".
- **D3 intake rule stands and is now stricter in practice.** ADR-RM-002 already says
  that material under confidentiality terms forbidding processor access must not enter
  the backend. Under co-location the owner should additionally satisfy themselves that
  such terms tolerate co-residency with an unrelated production workload. **If a
  specific engagement cannot tolerate it, that engagement's material must not enter
  the backend until RM-3 splits the workloads or adds application-level encryption.**
- **Incident scope widens:** a DaoPortal compromise is now an ADR-RM-002 **incident**
  for OsbornModel too, with the same 24-hour ledger row and the same 72-hour default
  client-notification posture if D3 is plausibly affected.

## 6. Residual risks (accepted, not eliminated) and review triggers

| # | Residual risk | Why it is not eliminated | Review trigger |
|---|---|---|---|
| R1 | **The host's 80 GB system disk is UNENCRYPTED** | CBS encryption cannot be enabled on an existing disk; re-creating the system disk would mean rebuilding DaoPortal production, which is out of scope. Mitigated by keeping **all** OsbornModel data on the encrypted CBS disk — but container **logs** (`/var/lib/docker`) and any future temp file still land unencrypted. Logs are metadata-only by ADR-RM-002 D6 contract | Any decision to rebuild the host; or D3 volume growing materially |
| R2 | **Shared reverse proxy** — one config file, one daemon, one process serving both products' TLS | Adding a second proxy would contend for 80/443 and is strictly worse | Any proxy upgrade/migration; any DaoPortal proxy change |
| R3 | **Shared kernel, shared Docker daemon, shared reboot** | Inherent to co-location; only workload separation fixes it | RM-3 (§7); any host-level incident affecting both |
| R4 | **`tccli` identity is the ROOT account** (`Uin == OwnerUin == 100044132677`), contrary to the owner's own minimal-CAM rule | Rotation to a scoped CAM sub-user is an owner action not yet performed | **Before any write/create operation** — this is a named blocker in the runbook |
| R5 | **uid 1000 collision** — Ubuntu cloud images give the default `ubuntu` account uid 1000, the same uid as the image's `node` user, so it co-owns the data root | That account already has passwordless sudo and could read the data regardless, so the collision adds no practical exposure today | If that sudo grant is ever removed: re-run `disk-setup.sh --uid 10990 --gid 10990` and add a matching `user:` to the Compose file |
| R6 | **Docker bridge subnet allocation** could in principle overlap `vpc-nzcqgmwt` or a DaoPortal network | Auto-allocation avoids a hard-coded collision but cannot be verified without host access | Runbook §J row 10, checked at deploy time |
| R7 | **Resource limits are sized from the host total, not from measured DaoPortal usage** | DaoPortal's actual footprint is unknown without host access | **Now a BLOCKING pre-deploy gate**, not an observation: runbook §G2' requires a ≥15-minute footprint measurement at a representative busy time, and forbids deploying if DaoPortal's steady state exceeds 2.5 vCPU or 6 GiB. `deploy.sh` additionally refuses to start unless MemAvailable ≥ 2.5 GiB and the 15-minute load average leaves the 1.5-CPU quota free. Neither is a substitute for the other |
| R8 | **Second-writer risk is higher than on a dedicated host** | Two products, potentially two operators, one SQLite file on one host | Any second human operator on this host; ADR-RM-003 renewal |
| R9 | **Runtime secrets persist in container metadata on the shared, UNENCRYPTED system disk** | Docker copies `env_file` values into the container's configuration under `/var/lib/docker`, where they survive reboots and are readable via `docker inspect`. The tmpfs env file avoids a *second* persistent copy but cannot prevent this one — it is inherent to env-based injection, and `src/config.ts` reads credentials from the environment. **Anyone with root or Docker access on this host can read every backend credential.** Mitigated only by: root-only access to that path, the single-operator boundary, and rotation on suspicion (ADR-RM-002 D5). Operationally: `docker inspect` output must never enter a log, ledger row, or chat | File-based secret delivery requires an application change — **RM-3 item**, alongside the workload split. Also reopened by any second operator on the host (see §5) |
| R10 | **Disk and I/O contention are only partly bounded** | The writable layer is eliminated (`read_only: true` + a 64 MiB tmpfs `/tmp`) and logs are capped at 30 MB, so the container cannot grow the shared disk at run time. But **image layers** still accumulate under `/var/lib/docker`, and there is **no I/O bandwidth limit** — `blkio` weights are best-effort and depend on the I/O scheduler, so claiming one would be decoration. `deploy.sh` gates on ≥5 GiB free before pulling and enforces a 2 GiB hard floor afterwards; the runbook requires explicit `docker image rm` of superseded digests | Any shared-disk free space below 5 GiB; any observed I/O contention in the §J checklist |

### Review trigger to split the workloads

This ADR is **reopened, and Option B (a dedicated CVM) reconsidered**, on any of:

1. **RM-3 start**, or the **ADR-RM-003 bridge expiry** (T+90 from cutover, or the one
   permitted ≤45-day renewal) — whichever comes first. RM-3's PostgreSQL + durable
   queue is the proper fix for R3 and R8 and is the intended exit.
2. Any incident in which one product's failure demonstrably caused the other's.
3. A second human operator gaining access to `daoportal-prod-sg` (§5).
4. A client engagement whose confidentiality terms cannot tolerate co-residency.
5. DaoPortal's measured footprint leaving OsbornModel less than its 1.5 CPU / 2 GiB.
6. The marginal cost drifting such that a dedicated CVM is no longer materially
   dearer than co-location.

## 7. Amendment to ADR-RM-001

**ADR-RM-001's assumption of a dedicated instance is hereby AMENDED by this
decision.** Specifically:

- ADR-RM-001's "Component mapping" row *"Always-on Node 22 web service → **Single
  CVM**"* now reads: **a single, resource-limited container on a CVM shared with
  DaoPortal production.**
- ADR-RM-001's reuse-verification checklist **item 3** ("current workloads
  inventoried … a conflicting workload = one that competes for the same port range,
  needs its own always-on memory headroom, or has a different security/residency
  posture") **fails** for this host. The owner has **knowingly overridden** that
  checklist item at the revised Gate B1, in favour of the mitigations in §4 and the
  RM-3 exit in §6. The checklist is not silently amended: item 3 remains the correct
  default rule, and this ADR is the recorded exception.
- ADR-RM-001's requirement **3 (exactly one writable instance)** remains
  operator-and-code-enforced, now with the additional co-location caveat in §3.4.
- ADR-RM-001's requirement **2 (encrypted persistent volume)** is met **only** by the
  dedicated CBS data disk; the host's system disk is unencrypted (R1).
- ADR-RM-001's **US$30/mo ceiling and STOP rule are unchanged**. The priced Option-A
  configuration is ≈**US$15.32/mo all-in** (runbook §A), comfortably under.
- The recommended-CVM-spec section (2C2G S5 / SA2 alternatives) is **not applicable**
  while Option A holds; it becomes live again if the §6 review trigger returns the
  program to Option B.

Everything else in ADR-RM-001 — the TKE/SCF rejections, the class rejections, the
region/residency choice, the outage budget, the monitoring independence requirement —
carries forward unchanged.

## 8. Consequences

- The deployment artifacts under `deploy/tencent/` are **normative**: changing a
  resource limit, the loopback binding, the network isolation, the logging cap, or the
  `create_host_path: false` guard is an amendment to this ADR, not a config tweak.
- The runbook's **DaoPortal impact checklist** (§J) is a required deliverable of every
  deploy, not a nicety: without a before/after proof, "we did not break DaoPortal" is
  an assertion rather than evidence.
- **ADR-RM-002** gains the co-residency compensating controls in §5 and a widened
  incident scope; its dated reconciliation section records this.
- **ADR-RM-003**'s single-writer enforcement is now operator-enforced **on a shared
  host**; its dated reconciliation section records this. The bridge expiry mechanism,
  its dates, and the CI gate are **unchanged**.
- RM-3's charter inherits an additional, explicit objective: **split the workloads**,
  alongside PostgreSQL and the durable queue.
