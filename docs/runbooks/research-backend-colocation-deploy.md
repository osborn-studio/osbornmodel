# Runbook: research-backend Option-A co-location deploy on `daoportal-prod-sg`

- Status: **DESIGN COMPLETE — NOTHING PROVISIONED, NOTHING BILLED.** This runbook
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

Every figure is sourced from `docs/adr/ADR-RM-001-pricing-appendix.md` (live capture
2026-07-26, ap-singapore, USD on the Tencent **international** site). Where the
appendix has no figure, this sheet says so rather than inventing one.

### Line items — recommended configuration

| # | Line item | Spec to create | Unit price (appendix) | USD/mo |
|---|---|---|---|---|
| 1 | **CBS data disk** | **20 GB `CLOUD_BSSD` (Balanced SSD), ENCRYPTION ENABLED**, ap-singapore-2, attached to `ins-cyx2yhye` | 0.11 USD/GiB/mo | **2.20** |
| 2 | **CBS snapshot policy** | Daily snapshot of that disk, 7-day retention | 0.0182 USD/GiB/mo | **0.36** |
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

**Verdict: ≈ US$15.32/mo all-in vs the US$30/mo ceiling — UNDER, with ≈US$14.68
of headroom.** The ADR-RM-001 STOP rule is not triggered. This is cheaper than the
appendix's ~US$17.92 reuse scenario because co-location adds no CVM line and the
one-JSON-credential design cuts SSM from ~$2.80 to $0.40.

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

```sh
# Record all of this to a file; it is the "before" half of the impact proof.
curl -sS -o /dev/null -w 'DAOPORTAL %{http_code} %{time_total}s\n' https://<daoportal-host>/   # ×3
docker ps --format '{{.Names}}\t{{.Status}}' | sort
sudo ss -ltnp
free -m ; df -h / ; uptime
sudo cp -a /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak.$(date -u +%Y%m%dT%H%M%SZ)   # or /etc/nginx/…
```

**[OWNER]** must supply DaoPortal's public URL — the agent must not guess it.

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

### G3'. [AGENT] nginx path

```sh
sudo install -D -m 0644 deploy/tencent/nginx-osbornmodel.conf \
     /etc/nginx/sites-available/research-api.osbornmodel.com.conf
sudo ln -s /etc/nginx/sites-available/research-api.osbornmodel.com.conf \
           /etc/nginx/sites-enabled/research-api.osbornmodel.com.conf
sudo nginx -t                 # DaoPortal-safety gate — must pass
sudo systemctl reload nginx   # reload, never restart
sudo certbot --nginx -d research-api.osbornmodel.com \
     --cert-name research-api.osbornmodel.com
```
Afterwards confirm certbot modified **only** this file — DaoPortal's file under
`sites-available` must be byte-identical to its pre-change state.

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

1. **[AGENT] Dry run first.** Every read-only gate runs; nothing is mutated:
   ```sh
   sudo ./deploy/tencent/deploy.sh \
     --image <tcr-host>/<ns>/osbornmodel-research-backend@sha256:<digest> \
     --env-command '<owner-supplied SSM read command>' \
     --daoportal-probe https://<daoportal-host>/ \
     --dry-run
   ```
2. **[OWNER]** Supply the env command. Reference recipe for the one-JSON credential
   (contains **no** secret value — it is a *read* command):
   ```sh
   tccli ssm GetSecretValue --SecretName osbornmodel/research-backend/prod \
     --VersionId <version> --output json \
   | jq -r '.SecretString | fromjson | to_entries[] | "\(.key)=\(.value)"'
   ```
   `deploy.sh` redirects this command's stdout **straight into** a 0600 root-owned
   file on tmpfs (`/run/osbornmodel/osbornmodel.env`). The value never enters a shell
   variable, is never echoed, and the command string itself is never printed — not
   even in `--dry-run`.
3. **[AGENT] Real run** — same command without `--dry-run`.

What the script gates on, in order (each one is fail-closed, no `--force` exists):
host identity via the instance metadata service (`ins-cyx2yhye`) → `/var/lib/osbornmodel`
is a mount point on a **different physical disk from `/`**, ext4, matching the
disk-setup attestation marker's UUID, owned by uid 1000, ≥1 GiB free → image is
digest-pinned → port 8990 free or held by our own container → **DaoPortal healthy
before we start** → pull and re-verify the digest → write the env file (validating
**key names only**) → `docker compose -p osbornmodel up -d` → **read the limits back
out of `docker inspect`** and fail if CPU/memory/pids are unlimited → **assert the
published host IP is `127.0.0.1`** and that no non-loopback listener exists on 8990 →
assert the container is on `osbornmodel_net` only → `/ready` reports `ready:true` →
`/health` 200 → **unauthenticated `GET /jobs` returns 401** → the set of other running
containers is unchanged → **DaoPortal still healthy**, and if it is not, the script
**automatically withdraws OsbornModel** (`compose down`) and re-probes.

4. **[AGENT]** Ledger the printed summary (it contains no secrets by construction).

### Reboot behaviour — know this before you are surprised by it

The env file lives on tmpfs and is **gone after a host reboot**. The container itself
restarts fine (Docker stores its environment in the container config, and
`restart: unless-stopped` brings it back), but a subsequent `docker compose up` would
fail with a missing env file. **After any host reboot, re-run `deploy.sh`.** This is a
deliberate trade: secrets never persist on the shared disk.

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

## J. [AGENT] DaoPortal impact checklist — the proof it never broke

Complete this table and put it in the ledger. Anything not 2xx/3xx, or any
unexplained delta, is an immediate stop-and-report.

| # | Check | Before | After G (proxy) | After H (deploy) | After I (shadow) |
|---|---|---|---|---|---|
| 1 | DaoPortal public endpoint HTTP status (×3) | | | | |
| 2 | DaoPortal public endpoint p95 latency | | | | |
| 3 | `docker ps` — DaoPortal container names + `Status` (uptime must NOT reset) | | | | |
| 4 | `ss -ltnp` — DaoPortal's listeners unchanged; 8990 loopback-only | | | | |
| 5 | `free -m` MemAvailable (must stay ≥ 1 GiB) | | | | |
| 6 | `df -h /` free on the shared 80 GB system disk (must stay ≥ 5 GiB) | | | | |
| 7 | Proxy config: DaoPortal's site block byte-identical to its backup | | | | |
| 8 | Proxy service uptime (`systemctl show -p ActiveEnterTimestamp`) — a **reload** must not reset it | | | | |
| 9 | DaoPortal's TLS certificate — same serial as before | | | | |
| 10 | Docker network subnets do not overlap the VPC or DaoPortal's networks (`docker network inspect osbornmodel_net`, `ip route`) | | | | |

Row 8 is the check that distinguishes a safe `reload` from a forbidden `restart`.
Row 9 catches a certificate lineage collision. Row 10 catches the one silent way a
new Docker bridge can blackhole an existing product's routes.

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
