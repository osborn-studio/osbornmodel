# Runbook: research-backend cloud deploy — Gates B1/B2

> # ⚠️ 本文档描述的架构**未被采用**。请勿照此部署。
>
> **实际部署的是腾讯云 Lighthouse,不是 CVM。** 本文余下内容(CVM 采购、CBS 独立云硬盘、
> TCR 镜像仓库、SSM 凭据、UptimeRobot)记录的是 B1 决策**之前**的计划形态,B1 当天被
> owner 改为复用已有的 Lighthouse 实例,后续实施与之分歧甚大。保留全文仅为决策留痕。
>
> **实际生效的架构与权威产物:**
>
> | 项 | 实际 | 本文档旧述 |
> |---|---|---|
> | 计算 | Lighthouse `lhins-hok407rj`(2C8G,已包年付至 2027-07-13,$0 边际) | 新购 CVM 2C2G |
> | 存储 | **LUKS 文件加密卷** `/var/lib/osbornmodel`(4G,建在系统盘上) | 独立 CBS 云硬盘 |
> | 镜像 | **主机本地 `docker build`** | TCR 镜像仓库 |
> | 密钥 | 加密卷上 `secrets/backend.env`,容器**只读挂载**,不经 docker env | SSM 凭据管理 |
> | 外部监控 | GitHub Actions availability(5 分钟告警)+ synthetic-proof(6 小时深检) | UptimeRobot($9/月) |
> | 主机监控 | 腾讯云监控(barad_agent)+ `notice-jmxioeb2` 通知模板 | 同(未变) |
>
> **要复现当前部署,请以这些为准:**
> - `deploy/tencent/docker-compose.yml` — 实际容器定义(loopback 绑定、内存与 swap 限额、日志滚动、只读密钥挂载)
> - `deploy/tencent/nginx-osbornmodel-research-api.conf` — 实际 nginx 站点
> - `deploy/tencent/README.md` — 部署说明
> - `docs/runbooks/research-backend-cloud-rollback.md` — **已按实际架构重写,含回滚全流程**
> - 主机权威副本:`/var/lib/osbornmodel/compose/docker-compose.yml`、`/root/HOST-OWNERSHIP.md`
>
> **另外三条必须知道的实操事实(踩过坑):**
> 1. Mac 侧停服务必须用 `launchctl bootout`,**`stop` 会被 plist 里的 `KeepAlive=true` 立刻救活**。
> 2. `vercel env add` 当前版本**无法从 stdin 接收密钥**(要求 `--value`,会暴露在 argv),须走 REST API。
> 3. `com.refundai.health` 看门狗会在隧道 URL 轮换时**改写 Vercel 并重部署**,足以静默撤销割接;它与 backend、tunnel 均已 bootout 并通过 launchd disable 持久禁用,**移除该职责前不得重新启用**。

- Status(历史):**SKELETON — no provisioning has happened.** Owner Gates **B1** (CVM/CBS/
  bandwidth/COS/SSM specs + billing) and **B2** (secret rotation into SSM) were
  **CLOSED** as of that commit. This runbook was documentation only.
- Authority: RM-2 plan `2026-07-26-osbornmodel-rm2-cloud-backend-deployment.md`
  (sha `027f2125`) §9; platform decision **ADR-RM-001** (Tencent Cloud CVM,
  ap-singapore, 2C2G S5 recommended, dedicated CBS Balanced SSD, EIP + Caddy/Nginx TLS
  + `research-api.osbornmodel.com`, SSM secrets, TCR image, COS backups, CLS+Cloud
  Monitor, UptimeRobot external monitor, US$30/mo ceiling with STOP rule); pricing in
  **ADR-RM-001-pricing-appendix.md**; data governance **ADR-RM-002**; SQLite bridge
  **ADR-RM-003**.
- Supersedes the Render/Oregon version of this runbook (git history at `6700253`).
  Render Gates B1/B2 are **void**.
- Marking convention: every step tagged **[OWNER]** may only be performed by the
  owner, by hand, in the Tencent console / CloudShell / `tccli` under the owner's
  identity. Untagged steps are agent-side and touch no secrets and no billable
  resource. **No secret value (SecretId/SecretKey, bearer, provider key) may ever
  transit chat, git, osstack events, command arguments, or logs.**

## 0. Preconditions (verify before starting)

- [ ] This docs/preflight PR merged: ADR-RM-001 pivot + pricing appendix + Tencent
      runbooks + `scripts/rm2/tencent-preflight.sh` on `main`.
- [ ] Read-only preflight run by the **owner** (in CloudShell, preferred, or locally
      with a ReadOnlyAccess CAM identity) and its non-secret inventory recorded in the
      ledger: does `ubuntu-z1Ze` exist, what is it, and is ap-singapore confirmed for
      CVM/CBS/EIP.
- [ ] **Reuse-vs-new decision made** per the ADR-RM-001 checklist (all six YES → reuse
      `ubuntu-z1Ze`; any NO → new CVM).
- [ ] **Priced monthly total** for the chosen config confirmed under **US$30/mo**; if
      over (e.g. S5 2C4G), the ADR-RM-001 **STOP rule** applies — owner re-approval
      required before continuing.
- [ ] `research-backend` CI green on `main` (required jobs + bridge-expiry gate PASS).
- [ ] Production image builds locally from `research-backend/Dockerfile`
      (digest-pinned `node:22.22.1-slim`, non-root `node` user, abi-gate entrypoint,
      HEALTHCHECK `/ready`).
- [ ] Owner explicitly re-opens Gates B1/B2 **in writing**. Without that, STOP.

## 1. Gate B1 — account, region, billing, spend limit [OWNER]

1. **[OWNER]** Sign in to the Tencent Cloud **international** account
   (`intl.cloud.tencent.com`) with the owner identity; enable MFA. ap-singapore is
   billed in **USD** on the international site (ADR-RM-001-pricing-appendix FX note).
2. **[OWNER]** Confirm region **ap-singapore** and an availability zone (e.g.
   Singapore Zone 1).
3. **[OWNER]** Attach/verify billing; re-verify published prices still match the
   pricing appendix (>25% adverse change reopens only the cost-ceiling section).
4. **[OWNER]** Set a **billing alert / spend limit** at the US$30/mo ceiling (Tencent
   "Budget"/"Billing alarm"). Confirm the chosen config's priced total is under it.
5. **[OWNER]** Create a **minimal-privilege CAM sub-user / role** for any automation
   (e.g. CI): least privilege for TCR push/pull and, if used, deploy — **never** the
   root account keys. Do not create long-lived main-account keys for agents.

## 2. Gate B1 — compute: reuse `ubuntu-z1Ze` OR provision new CVM [OWNER]

**If REUSE (`ubuntu-z1Ze`, checklist all-YES):**

1. **[OWNER]** Confirm the instance has headroom for the backend (≥2C2G effective,
   memory for FTS5 rebuilds) and no conflicting workload (port/memory/residency).
2. **[OWNER]** Attach a **new dedicated CBS Balanced SSD data disk** (e.g. 20 GB) to
   `ubuntu-z1Ze`; **do not** reuse an existing shared disk. This disk is the
   single-writer data root and belongs to the backend container only.
3. Skip to §3 (CBS mount).

**If NEW CVM:**

1. **[OWNER]** Create a CVM: **Standard S5.MEDIUM2 (2C2G)** recommended (S5.MEDIUM4
   2C4G only after the STOP-rule re-approval; SA2 AMD is the documented cost-down
   alt), image **Ubuntu LTS**, region **ap-singapore**, Zone 1.
2. **[OWNER]** System disk: default; **add a dedicated CBS Balanced SSD data disk**
   (e.g. 20 GB) — this is the mounted data root, separate from the system disk.
3. **[OWNER]** Assign an **EIP (Elastic IP)** to the instance (bill-by-traffic per the
   pricing appendix).
4. **[OWNER]** Never enable auto-scaling / scaling groups — RM-2 requires **exactly
   one** writable instance (ADR-RM-001 req 3). The single-writer property is
   **operator-enforced** on CVM (unlike Render); attaching this data disk to any
   second instance is a **forbidden action**.

Agent-side (docs only): record instance ID, region/zone, spec, disk size, and the EIP
(non-secret) in `docs/evidence/rm2/EXECUTION_LEDGER.md`.

## 3. Gate B1 — CBS mount, single data root [OWNER]

1. **[OWNER]** On the CVM, partition/format the CBS data disk (ext4) and mount it at
   **`/var/lib/osbornmodel`**; add an `/etc/fstab` entry (mount by UUID) so it
   survives reboot.
2. **[OWNER]** Ensure the mount is owned by the container's non-root runtime user and
   is the **only** writable location for the database (`DATABASE_PATH` lives under it).
   The container contract (Task 4) refuses to start with a DB path outside this root.
3. **[OWNER]** Confirm the disk is a real POSIX filesystem (not a network/FUSE mount) —
   required for `better-sqlite3` WAL.

## 4. Gate B1 — image: GitHub Actions → TCR → CVM pull [OWNER + agent]

1. Agent-side: the GitHub Actions build (existing `research-backend-ci.yml` image job,
   extended in Task 4) builds the exact digest-pinned production image.
2. **[OWNER]** Create a **TCR** (Tencent Container Registry) instance/namespace in
   ap-singapore; create a **push** credential for CI (store as a GitHub Actions secret,
   never in git) and a **pull** credential for the CVM (store only on the CVM /
   in SSM).
3. **[OWNER]** On the CVM, `docker login` to TCR with the pull credential and pull the
   pinned image tag. The image contains **no source-time secrets** (Task 4 contract).
4. Rollback lever: redeploying a **prior image tag** from TCR is the container-level
   rollback (see the rollback runbook).

## 5. Gate B2 — secrets into SSM (names only here; values only into SSM) [OWNER]

**[OWNER]** Generate **NEW** values (do not reuse Mac-era values) and store them in
**Tencent Secrets Manager (SSM)** — never in the image, never in a plaintext
`.env` committed anywhere, never in chat/git/logs. Inject them into the container at
runtime (Compose reads from SSM via an entrypoint fetch or a sidecar, resolved on the
CVM only). Set, by name (per `research-backend/src/config.ts`):

Required:

- `BACKEND_API_KEY` — newly generated high-entropy bearer for this deployment.
- `NODE_ENV` = `production` (activates the db-path guard **and the provider guard**).
- `DATABASE_PATH` = `/var/lib/osbornmodel/research.db`.
- `DATA_ROOT` = `/var/lib/osbornmodel`.

LLM providers (per the owner's provider setup):

- `PRIMARY_PROVIDER`, `PRIMARY_API_KEY`, `PRIMARY_BASE_URL` (optional), `PRIMARY_MODEL`.
- `VERIFIER_PROVIDER`, `VERIFIER_API_KEY`, `VERIFIER_BASE_URL` (optional),
  `VERIFIER_MODEL`.

Search providers (Brave-first router per 2026-07-14 owner decision):

- `SEARCH_PROVIDER` (usually `router`), `BRAVE_SEARCH_API_KEY`,
  `BRAVE_ANSWER_API_KEY` (optional), `ANYSEARCH_API_KEY` (optional),
  `SEARCH_API_KEY` (legacy tavily only).

Optional tuning: `PORT` (default 8990), `JOB_TIMEOUT_MS`, `JOB_CONCURRENCY`.

**Provider guard (fail-closed, `src/provider-guard.ts`).** Under `NODE_ENV=production`
the three provider variables above are **mandatory and may not be mock**:
`PRIMARY_PROVIDER` / `VERIFIER_PROVIDER` unset (they would default to `mock`) or set to
`mock`, and a search provider resolving to `mock` or `none` (i.e. `SEARCH_PROVIDER`
unset with no `BRAVE_SEARCH_API_KEY` / `SEARCH_API_KEY`), are each a **hard startup
refusal**: one `[startup] FATAL config …` line naming the offending variable, then
`exit 78`. The process never reaches `serve()`, so `/ready` cannot return 200 on a
misconfigured instance. This closes the observed fail-open where a container with no
provider env came up fully green while serving mock research as real analysis.

**Container memory flags (deploy time — not in any file in this repo).** Run the
container with `--memory=768m --memory-swap=768m --memory-reservation=256m`. Equal
`--memory-swap` and `--memory` disables swap for the container, so OOM is deterministic
and a runaway cannot consume the host's shared swap and thrash the co-resident
`work-monitor` before the OOM killer acts (observed default: `MemorySwap` = 2× memory).

Rules:

- **[OWNER]** Values are created/typed only in SSM (or via `tccli ssm CreatePmSecret`
  with the value entered through a hidden prompt). Never into chat, git, terminal
  history visible to the agent, or logs.
- **[OWNER]** Retain old Mac credentials only through the bounded rollback window
  (plan §9 Step 2), then revoke them.

## 6. Gate B1 — network: EIP + Caddy/Nginx TLS + domain + security group [OWNER]

1. **[OWNER]** Point DNS **`research-api.osbornmodel.com`** (A record) at the EIP.
2. **[OWNER]** Install **Caddy** (auto-TLS via Let's Encrypt) or **Nginx + certbot** on
   the CVM as the TLS-terminating reverse proxy in front of the container
   (`localhost:8990`). Caddy is preferred for automatic certificate management.
3. **[OWNER]** Security group (Tencent firewall) — **least privilege**:
   - inbound **443/tcp from 0.0.0.0/0** (public HTTPS origin);
   - inbound **22/tcp from the owner's fixed IP only** (never `0.0.0.0/0`);
   - **no** inbound 8990 from the internet (only the local reverse proxy reaches it);
   - **no** inbound 80 except the ACME challenge if the TLS tool needs it (Caddy can
     use TLS-ALPN on 443).
4. **[OWNER]** Confirm the backend Bearer is enforced on every route except
   `/health` + `/ready` (PR #26 fail-closed contract).

## 7. Agent-side verification (after B1/B2, no secrets seen)

1. Owner exports `ORIGIN` (non-secret, `https://research-api.osbornmodel.com`) and
   `SHADOW_BEARER` into the agent run's environment via a secret-safe channel (typed
   by owner into the shell env, never into chat/git). Then:

   ```sh
   cd research-backend
   ORIGIN=https://research-api.osbornmodel.com SHADOW_BEARER=… \
     npx tsx scripts/rm2/shadow-smoke.ts --out shadow-smoke-report.json
   ```

   Full run (includes the LLM-spending diligence job journey). For spend-free re-runs
   add `--skip-jobs`. The script refuses any `trycloudflare.com` origin and never
   prints the bearer.
2. Restart behavior: run with `--wait-restart`, and while the script waits, **[OWNER]**
   `docker compose restart` the backend on the CVM. The script must observe `/ready`
   503→200 within the bounded window, and the CBS-mounted DB must remain intact.
3. Append to `docs/evidence/rm2/EXECUTION_LEDGER.md`: timestamps, status codes,
   latencies, correlation IDs, output digests — **never payload bodies or secrets**
   (the report JSON already enforces this).

## 8. Monitoring wiring (ADR-RM-001)

1. **[OWNER]** **UptimeRobot** — PRIMARY external monitor, outside Mac / Vercel /
   Cloudflare / **Tencent**:
   - keyword monitor on `GET https://research-api.osbornmodel.com/ready` asserting
     `"ready":true`;
   - keyword alert on `"bridgeExpired":true` (ADR-RM-003 red flag);
   - alert contacts: owner.
2. **[OWNER]** **Cloud Monitor** (Tencent) — CVM CPU/mem/disk alarms and a restart
   alarm; supplemental to UptimeRobot, not the sole monitor. **CLS** — ship container
   logs with short (7-day) retention (cost lever, ADR-RM-001-pricing-appendix).
3. **[OWNER]** GitHub repo secrets (Settings → Secrets → Actions): set `SHADOW_ORIGIN`
   and `SHADOW_BEARER` to un-inert `.github/workflows/rm2-synthetic-proof.yml`
   (supplemental proof runner, every 6 h, spend-free `--skip-jobs`, report artifact).
4. Agent-side: trigger one `workflow_dispatch` run, confirm PASS and that the uploaded
   artifact contains no secrets; ledger the run URL + conclusion.

## 9. Rollback / abort

- Provisioning failure at any B1/B2 step: stop, ledger the failure (non-secret), leave
  Gates closed. See `research-backend-cloud-rollback.md` for the Vercel-origin rollback
  to the Mac.
- **[OWNER]** If aborting after secrets were set: disable/delete the SSM secrets,
  revoke the new provider keys, detach/delete the new CBS data disk (and the CVM if
  newly provisioned), keep Mac-era credentials in place.
- Container-level rollback: redeploy a prior TCR image tag (see rollback runbook).
