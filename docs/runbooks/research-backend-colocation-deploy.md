# Runbook: research-backend Option-A co-location deploy on `daoportal-prod-sg`

> # ⚠️ SUPERSEDED 2026-07-26 — DO NOT EXECUTE THIS RUNBOOK
>
> Ledger row `rm2-CORRECTION-z1Ze-is-a-real-separate-lighthouse-server`
> (main `eb89b13`) **supersedes Option A**, and it landed while this design was
> being written. Nothing here has been executed, and nothing here should be.
>
> **What was wrong.** The preflight that produced Option A queried only
> `cvm DescribeInstances`. Tencent **Lighthouse** (轻量应用服务器) is a separate
> product line invisible to CVM APIs, so the conclusion that "`ubuntu-z1Ze` is
> merely the OS hostname of `daoportal-prod-sg`" was an agent error.
> `Ubuntu-z1Ze` = **`lhins-hok407rj`** is a real, independent server:
> 2 vCPU / **1.9 GiB RAM**, 40 GB CLOUD_SSD (16 GB free), Ubuntu 24.04, RUNNING,
> public **43.160.240.156**, **prepaid through 2027-07-13**, already running
> **Docker 29.1.3 + Compose 2.40.3** and **nginx**, carrying only a lightweight
> loopback-bound `work-monitor` container.
>
> **Why it supersedes Option A.** z1Ze is strictly better: separate from
> DaoPortal production, compute already paid for, tooling already present. The
> entire shared-fate argument this runbook exists to mitigate largely evaporates.
>
> **Retargeting is a redesign, not an edit.** Every one of these changes:
> 1.9 GiB total RAM makes the 2 GiB memory limit **impossible** (needs roughly
> 1 CPU / 768 MiB); there is **no CBS data disk and no encrypted volume**, so
> ADR-RM-002's encryption-at-rest requirement needs a Lighthouse data disk,
> file/volume-level encryption, or a documented amendment — an **open question
> on main**, not something to assume; the proxy is **nginx**, not Caddy; access
> is via **TAT** (`tat_agent` online), not SSH; the firewall is **Lighthouse's**
> (22 open to `0.0.0.0/0` — a hardening candidate; **443 not open**), not
> security group `sg-8vvmtet2`. Those are owner decisions, so this branch stops
> here rather than guessing at them.
>
> **What still carries over, and is why this branch was kept rather than
> deleted:** the ADR-RM-002 and ADR-RM-003 dated reconciliations (residency,
> trust boundary, single-writer on *any* shared host, bridge expiry unchanged)
> are host-agnostic and remain correct; ADR-RM-004's risk framework applies to
> z1Ze too, since that host is also shared (with `work-monitor`); and the
> hardening in `deploy/tencent/` — loopback-only publication, transactional
> deploy with automatic withdrawal, the disk-setup destructive-safety gates,
> bounded writable storage, the read-back-the-limits assertions — is reusable
> almost verbatim against a re-parameterised host.
>
> **This PR must not be merged as an instruction.** See the report accompanying
> it; the owner decides whether to retarget, keep this as a superseded record,
> or discard it.

- Status: **SUPERSEDED (see above). DESIGN COMPLETE — NOTHING PROVISIONED, NOTHING BILLED.** This runbook
  and the artifacts under `deploy/tencent/` prepare the deployment so that execution
  is mechanical once the two blockers below clear. No step in this document has been
  executed.
- Authority: **ADR-RM-004** (co-location risk acceptance) · **ADR-RM-001** (Tencent
  CVM ap-singapore) + its pricing appendix · **ADR-RM-002** (data governance) ·
  **ADR-RM-003** (bounded SQLite bridge). Owner decision recorded in the ledger row
  `rm2-gate-B1-revised-option-A` (main `feb6619`), refined at main `e63b652`.
- Relationship to the generic runbook: this document **extends and, for Option A,
  supersedes** `research-backend-cloud-deploy.md` §2 (compute), §3 (CBS mount), §6
  (network/proxy). Its §1 (account/billing), §4 (TCR), §5 (SSM), §7 (shadow
  verification), §8 (monitoring) still apply and are referenced, not duplicated.
  `research-backend-cloud-rollback.md` (Vercel-origin rollback) and
  `research-backend-cloud-restore.md` (COS/CBS restore) are unchanged.
- Lane convention: **[OWNER]** steps may only be performed by the owner, by hand,
  under the owner's identity (Tencent console / CloudShell / `tccli`, SSH, billing,
  secrets). **[AGENT]** steps touch no secret and no billable resource.
  **No secret value may ever transit chat, git, osstack events, command arguments,
  or logs.**

---

## BLOCKERS — both must clear before ANY step below runs

1. **[OWNER] Confirm the billable spec sheet** in §A. Until then nothing is created;
   the ADR-RM-001 STOP rule is in force.
2. **[OWNER] Grant agent host access** — add the agent's public key to
   `~/.ssh/authorized_keys` for a **non-root** account on `daoportal-prod-sg`. The
   network path is already open (security group `sg-8vvmtet2` allows 22/tcp from
   `144.229.28.164/32`, which is this Mac), but the key `id_ed25519_macmini` is not
   authorized on the host. Every on-host step below is blocked until it is.

Additionally recommended before any **write** operation: **rotate the `tccli`
identity off the ROOT account** (`Uin == OwnerUin == 100044132677`) to a scoped CAM
sub-user. This violates the owner's own minimal-CAM rule today and is recorded as a
residual risk in ADR-RM-004.

---

## The host, as measured (read-only preflight, 2026-07-26)

| Property | Value |
|---|---|
| Instance | `daoportal-prod-sg`, `ins-cyx2yhye`, ap-singapore-2 |
| Spec | SA9.LARGE8 — **4 vCPU / 8 GiB**, Ubuntu 24.04, POSTPAID_BY_HOUR |
| Public IP | 43.156.186.207 · VPC `vpc-nzcqgmwt` / subnet `subnet-omeo3nam` |
| System disk | CLOUD_BSSD **80 GB, UNENCRYPTED**, no data disk attached |
| Security group | `sg-8vvmtet2`: 22/tcp from `144.229.28.164/32`; 80/tcp and 443/tcp from `0.0.0.0/0`. **Nothing else.** |
| Existing workload | **DaoPortal PRODUCTION** — 80/443 are already served by its reverse proxy |

**This is another product's production host.** Everything below is written so that
the worst realistic OsbornModel failure is an OsbornModel outage, never a DaoPortal
outage.

---

## A. [OWNER] BILLABLE SPEC SHEET — confirm before anything is created

> **⚠️ SUPERSEDED TWICE — this sheet is retained only as a worked method.**
> (1) Its target host is superseded (see the note at the top of this runbook).
> (2) Its **CBS figures were wrong**: ledger row `rm2-cbs-pricing-correction`
> (main `e63b652`) records a **live read-only `InquiryPriceCreateDisks`** that
> **contradicts the ADR-RM-001 pricing appendix by 3-7×**. The appendix's
> "0.11 USD/GiB/mo Balanced SSD" is neither the hourly nor the monthly rate for
> ap-singapore. Actual quotes for a **10 GB** data disk: `CLOUD_PREMIUM` **$3.50/mo**
> prepaid ($3.60 postpaid), `CLOUD_BSSD` **$7.50/mo** prepaid ($7.20 postpaid),
> `CLOUD_SSD` **$12.50/mo** prepaid — i.e. effective **~$0.75/GB-mo for BSSD** and
> **~$0.35/GB-mo for PREMIUM**, verified linear at 10/50/100/500 GB.
> **The corrected marginal total is US$5.3-11.3/mo Tencent + $9 UptimeRobot =
> US$14.3-20.3/mo all-in — still UNDER the US$30 ceiling, so the STOP rule is still
> not triggered**, but the disk **tier** (PREMIUM vs BSSD) is an open owner decision
> and a 20 GB BSSD would have cost ~$15/mo, not $2.20. **ADR-RM-001's pricing appendix
> needs correcting** — that is a separate change, not made on this superseded branch.
>
> The uncorrected table below is left intact so the error is auditable. **Do not use
> its CBS numbers.** Everything else in it (the SSM one-JSON-credential optimization,
> the honestly-recorded gaps, the ceiling arithmetic method) still stands.

Every figure below is sourced from `docs/adr/ADR-RM-001-pricing-appendix.md` (live
capture 2026-07-26, ap-singapore, USD on the Tencent **international** site). Where the
appendix has no figure, this sheet says so rather than inventing one.

### Line items — recommended configuration

| # | Line item | Spec to create | Unit price (appendix) | USD/mo |
|---|---|---|---|---|
| 1 | **CBS data disk** ❌ *price wrong, see banner* | **20 GB `CLOUD_BSSD` (Balanced SSD), ENCRYPTION ENABLED**, ap-singapore-2, attached to `ins-cyx2yhye` | 0.11 USD/GiB/mo — **contradicted; actual ~0.75** | **2.20** → *actually ~15.00* |
| 2 | **CBS snapshot policy** ❌ *price wrong* | Daily snapshot of that disk, 7-day retention | 0.0182 USD/GiB/mo | **0.36** → *~0.2 per the live inquiry* |
| 3 | **COS bucket** | One private, encrypted bucket, ap-singapore, for `rm2:backup` exports (~8 MB each, rolling 35 days per ADR-RM-002) | 0.016 USD/GB/mo + negligible requests | **0.05** |
| 4 | **SSM credential** | **ONE credential holding all backend secrets as a single JSON document** — see the optimization note below | 0.40 USD/credential/mo | **0.40** |
| 5 | **CLS log ingest** | Container logs, ~1 GB/mo indexed, **7-day retention** (retention is the cost lever) | 0.032/GB write + 0.066/GB index + 0.00243/GB/day storage | **1.50** |
| 6 | **KMS** | CMK backing CBS disk encryption and SSM | **not on the SSM/CBS pages; not fetched live** — carried as a contingency | **1.00** |
| 7 | **Public egress** | ~10 GB/mo marginal traffic on DaoPortal's **existing shared** EIP (bill-by-traffic) | 0.081 USD/GB | **0.81** |
| 8 | **CVM compute** | none — reuses `ins-cyx2yhye`, already funded by DaoPortal | — | **0.00** |
| 9 | **TCR** | One namespace + one small image, infrequent pulls | **NOT PRICED in the appendix** — the appendix explicitly records this as an unfetched gap. Expected negligible/free-tier; **owner must confirm at creation.** | **unknown** |
| 10 | **Cloud Monitor** | Basic CVM metrics + alarms | Free tier **assumed, not fetched live** (appendix gap) | **0.00** |
| | **Tencent marginal subtotal** | | | **6.32** |
| 11 | **UptimeRobot Solo** | External monitor, off-Tencent — **part of the US$30 ceiling by ADR-RM-001's definition** | 9.00 USD/mo | **9.00** |
| | **TOTAL, ALL-IN** | | | **≈ US$15.32 / month** |

**Verdict as originally computed: ≈US$15.32/mo all-in vs the US$30 ceiling.**
**CORRECTED verdict using the live disk quotes: US$14.3-20.3/mo all-in** (10 GB;
PREMIUM at the low end, BSSD at the high end) — **still UNDER US$30, so the
ADR-RM-001 STOP rule is still not triggered**, but the headroom is roughly $10-16
rather than $14.68, and the disk **tier** is an unresolved owner decision. The
one-JSON-credential design (SSM ~$2.80 → $0.40) holds in both versions.

### Cheaper option, if the owner prefers the minimum

| Change | Effect |
|---|---|
| **10 GB** `CLOUD_BSSD` instead of 20 GB (10 GB is the zone minimum; ap-singapore-2 offers CLOUD_BSSD / CLOUD_SSD / CLOUD_HSSD / CLOUD_PREMIUM) | disk 2.20 → **1.10**, snapshot 0.36 → **0.18**; total **≈ US$14.04/mo** |

Recommendation: **take the 20 GB.** The database is ~8 MB today; 10 GB is still
~1000× headroom, so the $1.28/mo saved buys very little, while growing a disk later
is an owner-gated operation on a **production host shared with DaoPortal** — the kind
of change worth not needing.

### SSM cost optimization — one JSON credential, not seven

The generic runbook §5 lists ~13 environment names (bearer, 2× LLM provider triples,
4× search keys, tuning). Stored as separate SSM credentials at 0.40 USD each that is
~US$2.80/mo. Store them instead as **one** credential whose `SecretString` is a
single JSON object:

```
Secret name: osbornmodel/research-backend/prod
SecretString: {"BACKEND_API_KEY":"…","PRIMARY_PROVIDER":"…", … }
```

Cost falls to **US$0.40/mo** (saving ≈US$2.40/mo) and rotation becomes one atomic
version bump instead of thirteen. `deploy.sh` consumes it through `--env-command`
(§H). Trade-off, recorded: coarser granularity — a reader of that one credential
reads every backend secret. Acceptable here because there is exactly one reader (the
host) and one human (the owner); revisit if a second identity ever needs a subset.

### Figures this sheet could NOT source

- **TCR storage/pull pricing** — the appendix records it as not fetched. Do not
  assume $0; read it at creation time and ledger the figure.
- **KMS CMK charge** — not on the SSM or CBS pages; the $1.00 above is the
  appendix's conservative contingency, not a quoted price.
- **Cloud Monitor free tier** — assumed $0, not fetched live (appendix gap).
- **Whether CBS snapshot billing is incremental or full-size** — the appendix gives
  only 0.0182 USD/GiB/mo. Line 2 budgets the full disk size, which is conservative.
- **Whether the existing EIP already has a bandwidth package** absorbing line 7. If
  it does, the total drops by up to $0.81.

**[OWNER] CONFIRM OR AMEND THIS SHEET. Nothing is created until you do.**

---

## B. [OWNER] Prerequisites

1. **[OWNER]** Confirm §A in writing (a ledger row).
2. **[OWNER]** Add the agent's SSH public key to a **non-root** account's
   `authorized_keys` on `daoportal-prod-sg`. Do not open 22/tcp any wider; the
   existing `144.229.28.164/32` rule is correct.
3. **[OWNER]** Rotate `tccli` to a scoped CAM sub-user (recommended, see Blockers).
4. **[OWNER]** Set / verify the Tencent billing alarm at the US$30 ceiling.
5. **[OWNER]** Point DNS **A record `research-api.osbornmodel.com` → 43.156.186.207**
   and let it propagate. Do this BEFORE §G, or ACME will fail in a retry loop.
6. **[AGENT]** Confirm `research-backend` CI is green on `main` and that the
   production image builds from `research-backend/Dockerfile`.

---

## C. [OWNER] Create and attach the encrypted CBS data disk

1. **[OWNER]** Create a CBS disk with **exactly** the §A line-1 spec: **20 GB,
   `CLOUD_BSSD`, ENCRYPTION ENABLED, zone ap-singapore-2** (same zone as
   `ins-cyx2yhye` — a disk in another zone cannot attach).
   - Encryption **must** be enabled at creation. **CBS encryption cannot be turned on
     for an existing disk**; getting this wrong means creating a new disk, not fixing
     this one. This is the single irreversible choice in the whole procedure.
2. **[OWNER]** Attach it to `ins-cyx2yhye`. **Do not** create it with
   "delete-with-instance" semantics that would tie OsbornModel's data lifecycle to
   DaoPortal's instance lifecycle.
3. **[OWNER]** Create the daily snapshot policy (§A line 2) and bind it to this disk
   **only** — not to the shared system disk.
4. **[AGENT]** Ledger (non-secret): disk id, size, type, **encryption = true**, zone,
   attach time, and the device name the guest sees.

**Do not touch DaoPortal's 80 GB system disk in any way.**

---

## D. Prepare the disk — `deploy/tencent/disk-setup.sh`

1. **[AGENT]** Identify the new device without touching it:
   `lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINTS` — the new disk is the ~20 GB block
   device with **no filesystem and no mountpoint** (typically `/dev/vdb`).
2. **[AGENT]** **Inspect first — this writes nothing and exits non-zero by design:**
   ```sh
   sudo ./deploy/tencent/disk-setup.sh --device /dev/vdb
   ```
   It refuses the system disk, anything mounted, anything with a holder, and
   **anything that already contains a filesystem or partition table**. If it reports
   existing content, **STOP** — you have the wrong device.
3. **[OWNER or AGENT with owner watching]** Format and mount:
   ```sh
   sudo ./deploy/tencent/disk-setup.sh --device /dev/vdb --confirm-erase
   ```
   Result: ext4 (label `osbornmodel`) on the bare device, a **UUID-based**
   `/etc/fstab` entry with `noatime,nofail`, mounted at `/var/lib/osbornmodel`, owned
   `1000:1000` mode `0750`, plus the `.osbornmodel-disk` attestation marker that
   `deploy.sh` requires.
   - `nofail` is deliberate: if this disk ever fails to appear, **the host still boots
     and DaoPortal still serves**; only OsbornModel refuses to start.
   - The script takes a timestamped backup of `/etc/fstab` before appending, and
     **refuses** to rewrite an existing entry for the mountpoint.
4. **[AGENT]** Ledger: filesystem UUID, mountpoint, `findmnt` output proving the
   mount source is **not** the system disk.

---

## E. [OWNER] SSM credentials — names only, values only into SSM

Follow `research-backend-cloud-deploy.md` §5 for the full name list. Option-A change:
store them as **one JSON credential** (§A optimization), named
`osbornmodel/research-backend/prod`.

- **[OWNER]** Generate **NEW** values; never reuse Mac-era values.
- **[OWNER]** Values are typed only into the SSM console or entered through a hidden
  `tccli` prompt. Never into chat, git, shell history, or logs.
- **[OWNER]** `NODE_ENV`, `DATA_ROOT`, `DATABASE_PATH`, `PORT` are **not** secrets and
  are already fixed in `deploy/tencent/docker-compose.yml`; do not duplicate them into
  SSM where they could silently diverge.
- **[AGENT]** Ledger: credential **name** and version id only.

---

## F. [OWNER + AGENT] Image → TCR

Unchanged from `research-backend-cloud-deploy.md` §4, with one Option-A hardening:
**the image reference used for deployment must be digest-pinned.** `deploy.sh`
refuses any reference that is not `…@sha256:<64 hex>` — a mutable tag cannot be
audited or rolled back on a host shared with another product's production.

**[AGENT]** Ledger the pushed digest.

---

## G. Reverse proxy — add a site, never touch DaoPortal's

This is the highest-risk section: DaoPortal's public availability runs through the
same proxy. Work in this exact order.

### G1. [AGENT] Detect which proxy is in use — do not assume

```sh
systemctl is-active caddy nginx apache2 2>/dev/null
sudo ss -ltnp 'sport = :443'
```

- Caddy active → use `deploy/tencent/Caddyfile.osbornmodel-snippet`.
- nginx active → use `deploy/tencent/nginx-osbornmodel.conf`.
- Something else (Apache, Traefik, a containerised proxy) → **STOP** and return to the
  owner. Do not improvise, and **never install a second proxy**: two daemons
  contending for 80/443 would take DaoPortal offline immediately.

**This cannot be determined without host access** and is the main open question in
this design.

### G2. [AGENT] Capture the DaoPortal baseline — before any change

**[OWNER]** must supply DaoPortal's public URL **and one representative functional
request** (a real endpoint that exercises its stack, not just `/`). The agent must not
guess either. A homepage 200 from a cached edge proves very little.

```sh
# Record all of this to a file; it is the "before" half of the impact evidence.
# 30 samples over ~60s, not 3: a single probe cannot distinguish a healthy
# service from an intermittently failing one.
for i in $(seq 1 30); do
  curl -sS -o /dev/null -w '%{http_code} %{time_total}\n' --max-time 10 https://<daoportal-host>/
  sleep 2
done | tee /root/daoportal-before.txt | awk '{c[$1]++; t[NR]=$2} END{for(k in c) printf "HTTP %s x%d\n",k,c[k]}'
# …and the same for the owner-supplied functional endpoint.

docker ps --format '{{.Names}}\t{{.Status}}\t{{.Image}}' | sort
docker stats --no-stream            # per-container CPU / MEM / PIDS
sudo ss -ltnp
free -m ; df -h / ; uptime ; cat /proc/loadavg
systemctl show -p ActiveEnterTimestamp caddy   # or nginx
echo | openssl s_client -connect <daoportal-host>:443 -servername <daoportal-host> 2>/dev/null \
  | openssl x509 -noout -serial            # certificate serial, for row 9
sudo cp -a /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak.$(date -u +%Y%m%dT%H%M%SZ)   # or /etc/nginx/…
```

### G2'. [AGENT] MEASURE DAOPORTAL'S FOOTPRINT — blocking gate

The resource limits are sized from the **host total** (4 vCPU / 8 GiB), not from
DaoPortal's measured usage, which is unknown until now (ADR-RM-004 R7). Before the
first deploy, sample DaoPortal at a **representative busy time** for **at least 15
minutes**:

```sh
# ≥15 minutes of samples; run it during DaoPortal's normal load, not at 04:00.
for i in $(seq 1 90); do
  { date -u +%FT%TZ; cat /proc/loadavg; free -m | awk '/Mem:/{print "mem_avail_mb",$7}';
    docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}} {{.PIDs}}'; }
  sleep 10
done | sudo tee /root/daoportal-footprint.txt
```

**BLOCKING RULE:** if DaoPortal's observed steady state exceeds **2.5 vCPU** or
**6 GiB**, do **not** deploy. Either reduce OsbornModel's limits (and update
`docker-compose.yml`, `deploy.sh`'s `EXPECT_*` constants and ADR-RM-004 together) or
escalate to **Option B (a dedicated CVM)**. Record the measured peak in the ledger and
in §J's "Before" column.

`deploy.sh` enforces a point-in-time version of the same rule (MemAvailable ≥ 2.5 GiB
and 15-minute load leaving 1.5 CPU free) and refuses to start otherwise — but a
point-in-time check is not a substitute for this window.

### G3. [AGENT] Caddy path (preferred)

1. Check for the shorthand hazard first:
   ```sh
   sudo caddy adapt --config /etc/caddy/Caddyfile --pretty >/dev/null && echo "adapts OK"
   head -40 /etc/caddy/Caddyfile
   ```
   If the Caddyfile is in **single-site shorthand form** (bare directives, no site
   address, no braces), it cannot host a second site block. **STOP** and return to the
   owner: converting DaoPortal's config to an explicit `host { … }` block is a
   separate, individually validated change and must not be bundled with this one.
2. Install the snippet:
   ```sh
   sudo install -D -m 0644 deploy/tencent/Caddyfile.osbornmodel-snippet \
        /etc/caddy/conf.d/research-api.osbornmodel.com.caddyfile
   ```
3. Add **exactly one line**, at column 0, at the very end of `/etc/caddy/Caddyfile` —
   and only if no equivalent import already exists:
   ```
   import /etc/caddy/conf.d/*.caddyfile
   ```
4. **Validate BEFORE reloading** — this is the DaoPortal-safety gate:
   ```sh
   sudo caddy validate --config /etc/caddy/Caddyfile
   ```
   Non-zero exit → **revert the import line and the snippet, and stop.** Never reload
   an unvalidated config on a host serving another product's production.
5. Reload, never restart:
   ```sh
   sudo systemctl reload caddy
   ```
   `reload` swaps config without dropping DaoPortal's listeners; `restart` drops them
   and is **forbidden** here.

### G3'. [AGENT] nginx path — THREE STAGES, in this order

**Do not install `nginx-osbornmodel.conf` first.** It references certificate files
that do not exist yet, so `nginx -t` would fail *and* leave a broken config enabled —
which would also break the **next unrelated nginx reload**, turning a future routine
DaoPortal change into a DaoPortal outage. The full commands are in the header of
`deploy/tencent/nginx-osbornmodel.conf`; the shape is:

1. **HTTP-only bootstrap** (an ACME-challenge server block with no `ssl_certificate`
   directive) → symlink into `sites-enabled` → `nginx -t` **passes** → `reload`.
2. **`certbot certonly --webroot -w /var/www/html -d research-api.osbornmodel.com
   --cert-name research-api.osbornmodel.com`.** The **webroot** authenticator is
   mandatory here: unlike `--nginx`, it writes **no** nginx configuration and triggers
   **no** reload, so it cannot perturb DaoPortal.
3. **Install the full file** over the bootstrap → `nginx -t` (now passes, the cert
   exists) → `reload`.

**On ANY `nginx -t` failure at any stage: remove the symlink, `nginx -t`, `reload`,
re-probe DaoPortal, and STOP.** Never "fix forward" on this host.

Afterwards confirm DaoPortal's own file under `sites-available` is byte-identical to
the backup taken in §G2.

### G4. [AGENT] Immediate DaoPortal re-probe — and instant revert if it degrades

Within 60 seconds of the reload:

```sh
curl -sS -o /dev/null -w 'DAOPORTAL %{http_code}\n' https://<daoportal-host>/   # ×3
```

If DaoPortal's status code is no longer 2xx/3xx: **remove the import line (or the
symlink), re-validate, reload, re-probe, and STOP.** Report before doing anything
else. Do not attempt to "fix forward" on another product's production host.

Then confirm the new hostname answers (503/502 is expected here — the container is
not deployed yet; what matters is that TLS terminates for the new name):

```sh
curl -sSI https://research-api.osbornmodel.com/ready
```

---

## H. Deploy — `deploy/tencent/deploy.sh`

1. **[OWNER]** Put the SSM read command into a **root-owned 0600 file** (preferred
   over passing it inline, which would place it in this script's world-readable
   `/proc/<pid>/cmdline`). Reference recipe for the one-JSON credential — it contains
   **no** secret value, it is a *read* command:
   ```sh
   sudo install -m 0600 /dev/null /root/osbornmodel-env-cmd
   sudo tee /root/osbornmodel-env-cmd >/dev/null <<'CMD'
   tccli ssm GetSecretValue --SecretName osbornmodel/research-backend/prod \
     --VersionId <version> --output json \
   | jq -r '.SecretString | fromjson | to_entries[] | "\(.key)=\(.value)"'
   CMD
   ```
   `deploy.sh` redirects this command's stdout **straight into** a 0600 root-owned
   file on tmpfs (`/run/osbornmodel/osbornmodel.env`). No value enters a shell
   variable, none is echoed, and the command string itself is never printed — not even
   in `--dry-run`.
2. **[AGENT] Dry run first.** Every read-only gate runs; nothing is mutated:
   ```sh
   sudo ./deploy/tencent/deploy.sh \
     --image <tcr-host>/<ns>/osbornmodel-research-backend@sha256:<digest> \
     --env-command-file /root/osbornmodel-env-cmd \
     --daoportal-probe https://<daoportal-host>/ \
     --dry-run
   ```
   `--daoportal-probe` is **required**; omitting it aborts with a usage error, and the
   only way past that is the deliberate `--no-daoportal-probe`.
3. **[AGENT] Real run** — same command without `--dry-run`.

What the script gates on, in order. Each is fail-closed; there is no `--force`:

- **Environment** — root, Docker Engine ≥ 24 (older engines mishandled host-IP-scoped
  published ports), and `ss` present (it is *required*, so the kernel-level binding
  assertion can never be silently skipped).
- **Host identity** — instance metadata service must report `ins-cyx2yhye`.
- **Data disk** — `/var/lib/osbornmodel` is a mount point, on a **different physical
  disk from `/`**, ext4, its UUID matching the `disk-setup.sh` attestation marker,
  owned by uid 1000, ≥1 GiB free.
- **Image** — must be `@sha256:`-pinned; digest re-checked after the pull.
- **Port** — 8990 free, or held by our own container.
- **Host headroom (pre-pull, pre-start)** — DaoPortal healthy; MemAvailable ≥ 2.5 GiB;
  15-minute load average leaving our 1.5-CPU quota free; **≥5 GiB free on the shared
  system disk before any image is pulled**. Also records `docker stats` for every
  container as baseline evidence.
- **Secrets** — env file written from the SSM read command; validated by **key names
  and counts only**, never values.
- **Then** `docker compose -p osbornmodel up -d`, after which a **withdrawal trap is
  armed**: any failure from here on rolls back to the previously deployed image, or
  removes the stack entirely if there was no previous deployment, saves the container
  logs to a root-only tmpfs file, and re-probes DaoPortal. **The deploy cannot
  half-apply.**
- **Post-start assertions** — CPU/memory/PID limits read back out of `docker inspect`
  and compared for **equality** (not merely "some limit"); read-only root filesystem;
  published host IP is exactly `127.0.0.1`; no non-loopback listener on 8990;
  container attached to `osbornmodel_net` only; data mount correct.
- **Smoke** — `/ready` reports `ready:true`, `/health` 200, unauthenticated
  `GET /jobs` returns **401**.
- **DaoPortal impact** — the set of other running containers is unchanged, DaoPortal
  passes **5 consecutive probes**, and the shared system disk is still above its
  2 GiB hard floor. Only then is the deploy committed and the trap disarmed.

4. **[AGENT]** Ledger the printed summary (it contains no secrets by construction),
   then complete §J including the 30-minute observation window.

### If the container fails to start with EROFS

The container runs with a **read-only root filesystem** (only the CBS data bind and a
64 MiB tmpfs `/tmp` are writable) so it cannot grow the shared system disk. If a
future dependency needs a writable path, **add a narrowly scoped tmpfs mount for that
path** — do **not** drop `read_only`, and do not "fix" it by deleting the assertion in
`deploy.sh`. Record any such change as an ADR-RM-004 amendment.

### Keeping the shared disk clean

Superseded image digests accumulate under `/var/lib/docker` on the **shared** system
disk. Remove them explicitly after a successful deploy:
`sudo docker image rm <old-digest-ref>`. **Never** `docker image prune -a` or
`docker system prune` — those would evict DaoPortal's images too.

### Reboot and restart behaviour — know this before you are surprised by it

- The env **file** lives on tmpfs and is gone after a host reboot. The container comes
  back on its own (`restart: unless-stopped`), but a subsequent `docker compose up`
  would fail on the missing file. **After any host reboot, re-run `deploy.sh`.**
- **Do not mistake this for secrecy.** Docker copies the environment into the
  container's own configuration under `/var/lib/docker` — on the shared,
  **unencrypted** system disk — where it persists across reboots and is readable via
  `docker inspect`. Anyone with root or Docker access on this host can read every
  backend credential. The tmpfs file only avoids a *second* persistent copy. See
  ADR-RM-004 R9 and ADR-RM-002's reconciliation §5. Practical consequences: never
  paste `docker inspect` output into a log, a ledger row, or chat; treat host root
  access as equivalent to credential disclosure and rotate on any suspicion.

---

## I. [AGENT] Shadow verification

Per `research-backend-cloud-deploy.md` §7, unchanged:

```sh
cd research-backend
ORIGIN=https://research-api.osbornmodel.com SHADOW_BEARER=… \
  npx tsx scripts/rm2/shadow-smoke.ts --out shadow-smoke-report.json
```

- `--skip-jobs` for spend-free re-runs; the full run exercises the LLM-spending
  diligence journey.
- `--wait-restart`: while the script waits, restart **only our project** —
  `docker compose -p osbornmodel -f deploy/tencent/docker-compose.yml restart` — and
  confirm `/ready` flips 503→200 and the CBS-mounted database is intact.
- **[AGENT]** Ledger timestamps, status codes, latencies, correlation IDs, digests.
  Never payload bodies, never secrets.

Co-location addition: run **one DaoPortal probe immediately after the restart test**.
A restart of our container must be invisible to DaoPortal.

---

## J. [AGENT] DaoPortal impact checklist — evidence, and its limits

Complete this table and put it in the ledger. Anything not 2xx/3xx, or any
unexplained delta, is an immediate stop-and-report.

**What this checklist can and cannot establish, stated honestly:** it can detect
obvious breakage — an outage, a restarted container, a lost listener, a mangled
config, a certificate collision, a routing conflict, a resource cliff. It **cannot**
prove the absence of subtle degradation (tail latency under real user load, I/O
contention, error rates inside DaoPortal's own application) because we have no access
to DaoPortal's internal telemetry. Claim only what the rows support: *"no impact was
detected by these checks over this window"*, never *"OsbornModel cannot affect
DaoPortal"*.

| # | Check | Before | After G (proxy) | After H (deploy) | After I (shadow) |
|---|---|---|---|---|---|
| 1 | DaoPortal homepage: **30 samples over 60s** — count of non-2xx/3xx (must be 0) | | | | |
| 2 | DaoPortal homepage latency: min / median / max over those 30 samples (median must not regress > 20%) | | | | |
| 3 | Owner-supplied **functional** endpoint: 10 samples, all 2xx, response size within 5% of baseline | | | | |
| 4 | Proxy access log: DaoPortal 5xx count in the trailing 10 minutes (must not increase) | | | | |
| 5 | `docker ps` — DaoPortal container names + `Status` (uptime must **NOT** reset) | | | | |
| 6 | `docker stats --no-stream` — DaoPortal's CPU% / MEM within its measured §G2' band | | | | |
| 7 | `ss -ltnp` — DaoPortal's listeners unchanged; 8990 present **only** on 127.0.0.1 | | | | |
| 8 | `free -m` MemAvailable (hard floor 1 GiB) and `/proc/loadavg` 1-min (≤ cores) | | | | |
| 9 | `df -h /` free on the shared 80 GB system disk (hard floor 2 GiB; warn under 5 GiB) | | | | |
| 10 | Proxy config: DaoPortal's site block byte-identical to its §G2 backup | | | | |
| 11 | Proxy service uptime (`systemctl show -p ActiveEnterTimestamp`) — a **reload** must not reset it | | | | |
| 12 | DaoPortal's TLS certificate — same serial as before | | | | |
| 13 | `docker network inspect osbornmodel_net` subnet does not overlap `vpc-nzcqgmwt`, `subnet-omeo3nam`, or any DaoPortal network (`ip route`, `docker network ls`) | | | | |
| 14 | **[OFF-HOST]** from the owner's machine or this Mac: `curl --max-time 5 http://43.156.186.207:8990/ready` **must fail** (connection refused / timeout) — the only real proof that 8990 is not publicly reachable | | | | |
| 15 | **[OWNER]** re-read security group `sg-8vvmtet2` with `DescribeSecurityGroupPolicies` — still 22 from `144.229.28.164/32` + 80/443 from `0.0.0.0/0`, and **no 8990 rule** | | | | |

Row 5 distinguishes "we added a container" from "we disturbed DaoPortal's".
Row 11 distinguishes a safe `reload` from a forbidden `restart`.
Row 12 catches a certificate lineage collision.
Row 13 catches the one silent way a new Docker bridge can blackhole existing routes.
Rows 14-15 are the only checks performed from **outside** the host, and are the ones
that actually establish the loopback-only claim — `deploy.sh`'s `ss` assertion proves
the binding, not off-host unreachability.

### Observation window — required before the deploy is called done

Keep probing DaoPortal every 60 seconds for **30 minutes** after §H, and re-check rows
5, 6, 8, 9 at the end. A container that leaks memory or spins CPU will not show up in
a check taken 10 seconds after start. Record the window's failure count in the ledger.

---

## R. Co-location rollback — remove OsbornModel, leave DaoPortal exactly as before

Execute in this order. After each step, re-probe DaoPortal.

1. **[AGENT] Stop and remove the container + its network — our project only:**
   ```sh
   cd deploy/tencent
   sudo OSBORNMODEL_IMAGE=<pinned> OSBORNMODEL_ENV_FILE=/run/osbornmodel/osbornmodel.env \
     docker compose -p osbornmodel -f docker-compose.yml down --remove-orphans
   ```
   The `-p osbornmodel` scope is what makes this safe. **Never** run a bare
   `docker compose down`, `docker system prune`, `docker network prune`, or
   `docker stop $(docker ps -q)` on this host — each of those would hit DaoPortal.
2. **[AGENT] Remove the proxy site** — the single import line, then the snippet file
   (Caddy) or the symlink then the file (nginx). Then `caddy validate` / `nginx -t`,
   then `systemctl reload`. Re-probe DaoPortal.
3. **[AGENT] Remove the secrets from the host:**
   `sudo shred -u /run/osbornmodel/osbornmodel.env && sudo rmdir /run/osbornmodel`
4. **[AGENT] Remove the image:** `sudo docker image rm <pinned-digest-ref>`
   (never `docker image prune -a` — it would evict DaoPortal's images too).
5. **[OWNER decision] Data.** Before unmounting, take a final `rm2:backup` export to
   COS and verify it with `rm2:restore-verify` (restore runbook). Only then:
   ```sh
   sudo umount /var/lib/osbornmodel
   sudo cp -a /etc/fstab /etc/fstab.bak.rollback.$(date -u +%Y%m%dT%H%M%SZ)
   # remove ONLY the line tagged "OsbornModel research-backend dedicated CBS data disk"
   sudo rmdir /var/lib/osbornmodel
   ```
6. **[OWNER] Detach and delete the CBS disk** and its snapshot policy in the console;
   stop the billing lines from §A. Verify DaoPortal's system disk is untouched.
7. **[AGENT] Vercel origin** — if production traffic had been cut over, follow
   `research-backend-cloud-rollback.md` (Vercel-origin rollback to the Mac, subject to
   the ADR-RM-003 rollback boundary).
8. **[AGENT] Final proof:** the DaoPortal impact checklist (§J) re-run end-to-end,
   with every row matching the original "Before" column. Ledger it.

DNS `research-api.osbornmodel.com` may be left pointing at the IP (it simply stops
resolving to a served site) or removed by the owner; either way DaoPortal is
unaffected, because the proxy dispatches by hostname.

---

## Open questions that cannot be answered without host access

These are genuinely unknown today and each is a decision point during execution:

1. **Which reverse proxy DaoPortal uses** (Caddy vs nginx vs something else), and
   whether its Caddyfile is in single-site shorthand form (§G1, §G3.1).
2. **DaoPortal's public hostname** — required for every impact probe (§G2).
3. **Whether Docker and Compose v2 are installed**, and whether DaoPortal itself runs
   under Compose (which project name).
4. **DaoPortal's actual CPU/memory footprint**, i.e. whether 4C8G minus 1.5C/2G leaves
   it the headroom it currently uses. The limits in §A/`docker-compose.yml` are sized
   from the host total, not from measured DaoPortal usage.
5. **The Docker subnet Docker will auto-allocate** for `osbornmodel_net`, and whether
   it overlaps `vpc-nzcqgmwt` or DaoPortal's existing networks (§J row 10).
6. **The guest device name** of the new CBS disk (§D1).
7. **Whether the existing EIP has a bandwidth package** absorbing §A line 7.
