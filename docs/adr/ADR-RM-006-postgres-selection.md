# ADR-RM-006: OsbornModel PostgreSQL selection — a new separate Supabase project vs TencentDB PostgreSQL (ap-singapore)

> # ✅ Accepted and implemented (2026-08-03)
>
> **RM-3B 首选目标:新建独立的 OsbornModel Research Supabase 项目。** 职责仅限
> `jobs` / `sections` / `reports` / `corpus` / 持久化队列。现有 portal-v2 Supabase
> (`closdssdyuahxomxacju`)**保持不变,不迁入研究数据**。
>
> **不复用 portal-v2 项目的依据已正式更换**:不是"跨产品边界"(该理由已撤回 —— 那个项目
> 就是 OsbornModel 自己的),而是 **workload / security / failure-domain 边界** ——
> 在线鉴权数据面 vs 长任务与队列数据面,负载、权限、备份、恢复、扩容周期均不同;
> worker 不应消耗 portal 连接预算;client-confidential 研究输入不应与 auth 数据默认共处;
> 队列故障或迁移不应波及登录与门户可用性。
>
> **TencentDB 保留为升级路径**(需独立 HA、明确 SLA、更长备份保留、私网或更高连接预算时再迁),
> 当前**不购买**;**当前不启用 Lighthouse IPv6**。
>
> ## ✅ RM-3B production gate: completed on real Supavisor
>
> The original comparison below used PgBouncer and therefore prohibited production migration until all
> 11 gates had been repeated against real Supavisor. That condition is now satisfied on the dedicated
> `OsbornModel Research` Supabase project (`xwawomhbenqjexuqiniv`, Singapore):
>
> 1. 真实 Supavisor transaction mode 测试
> 2. 锁定版本 pg-boss / Graphile Worker / 自研 SKIP LOCKED 对比
> 3. 双 worker 并发 claim
> 4. lease 过期、heartbeat、retry、dead-letter、cancel
> 5. 连接中断与 pooler 重连
> 6. **至少 2 小时持续运行** —— 不再以几十秒测试下结论
> 7. runtime 使用 transaction pooler,**禁用 prepared statements**
> 8. migration/admin 使用 session pooler
> 9. **独立的 runtime 与 migrator 凭据**
> 10. anon/authenticated 默认**无**研究表访问权
> 11. 备份与**独立**恢复演练
>
> All gates passed. Production cut over from SQLite to PostgreSQL on 2026-08-03. The authoritative
> acceptance record is `docs/evidence/rm3/2026-08-03-postgres-cutover.md`; the dated JSON files beside it
> contain the sanitized machine-readable evidence.
>
> ## 搜索策略裁决:`ILIKE + gin_trgm_ops`
>
> 理由:已覆盖原 17 条 fixture;已覆盖连续中文内部词的隐藏探针(tsvector 在此静默漏 4/6);
> 不依赖 TencentDB 专属的 `zhparser`;不引入 PGroonga 可用性依赖。
>
> **Completed:** short CJK probes, mixed-language/spacing cases, all **595 live corpus rows**, trigram
> index use and client latency were verified before cutover.


**Date:** 2026-07-26 · **Accepted:** 2026-08-03 · **Status:** Accepted / Implemented.
The comparison sections below are retained as the decision record. Live implementation evidence is in
`docs/evidence/rm3/`.

**Supersedes in part:** ADR-RM-005, whose §3 claim that pooler transaction mode breaks pg-boss and
Graphile Worker was derived from documentation and is now **shown by measurement to be wrong for
pg-boss and only partly right for Graphile Worker**. See §4.

---

## 1. Scope, and what is not up for discussion

The owner has narrowed the field to exactly two candidates:

- **Candidate 1 — a NEW, SEPARATE OsbornModel Supabase project.**
- **Candidate 2 — Tencent Cloud TencentDB for PostgreSQL, ap-singapore.**

**Already decided, not revisited here:**

- Reusing an existing shared Supabase project is **removed**, on *product-boundary* grounds: independent
  products must not share a business database, a connection budget, a permission boundary or a failure
  domain. Not latency, not IPv6.
- No TencentDB purchase now. No production database migration now. No IPv6 for the Lighthouse
  (IPv6 solves connectivity, not product isolation).

One factual note the owner should be aware of, offered **without reopening the decision**: the repo's own
ADR-RM-004 records `closdssdyuahxomxacju` as *"the Supabase project that `portal-v2` uses today"* — i.e.
as OsbornModel's own portal project, not the PA project. Whichever product owns it, the removal reason
applies with equal force: `portal-v2` is the user-facing critical path, and a research/queue workload
sharing its connection budget and failure domain would put the site at risk. A new, separate project is
correct either way. **Owner action: confirm which product owns `closdssdyuahxomxacju`** (§8).

---

## 2. Conclusion first

**Recommend Candidate 1 — a new, separate Supabase project — and stay on the pooler in
transaction mode, with a hand-rolled `FOR UPDATE SKIP LOCKED` queue.**

Three findings drive this, in order of weight. Only the first two rest on measurement; each is labelled:

1. **Cost (measured spec floor + cited list prices).** TencentDB ap-singapore has no small tier. The
   smallest class the API actually offers — measured via `DescribeClasses` — is 1 core / 2 GiB with a
   **10 GB storage floor**. List price **US$48.96/month** (cited, read 2026-07-26) plus storage, plus an
   unresolved CCN charge, giving a defensible range of **US$50.66 – US$94.46/month** (§5.5). The
   US$1.70 storage component is **derived arithmetic, not a published rate** — Tencent does not publish a
   Singapore storage price — and the US$43.80 CCN spread turns on a free-quota question that
   documentation cannot settle.

   A separate Supabase project costs **US$10/month marginal inside an existing paid organisation**, or
   **US$25/month as a new organisation**. So the honest cost ratio is **roughly 5× if D2 lands on the
   same org, and roughly 2× if it lands on a new org** — and against the *upper* TencentDB estimate,
   9× / 3.8×. The recommendation does not depend on which end of that range is right; every point in it
   is worse than $10–$25 for a dataset that ADR-RM-004 recorded at under 8 MB.

   **This comparison is not equivalent-capability, and should not be read as one.** TencentDB's price
   buys a dual-node HA instance with synchronous standby, a 99.95% availability SLA with service
   credits, and 7–1830 day backup retention. Supabase Micro is a single compute instance with a 7-day
   daily-backup window on Pro and no published SLA figure in the pages read. The claim being made is
   **not** "Supabase is cheaper for the same thing"; it is "the extra durability TencentDB sells is not
   worth 2–9× for this workload, and the owner should say so explicitly if they disagree" (§7, §8 D7).
2. **Transaction pooling is not the blocker ADR-RM-005 thought it was.** Measured *against PgBouncer
   1.24.1*: pg-boss 10.3.2 enqueued and consumed successfully through transaction mode, and so did
   Graphile Worker 0.16.6 and a hand-rolled queue. **This is a measurement of transaction-pooling
   semantics, not of Supavisor.** Supabase's shared pooler is Supavisor, a separate Elixir
   implementation that was never contacted; applying these results to it is an INFERENCE. It is a
   well-founded one — Supabase's own Dedicated Pooler *is* PgBouncer, and the semantics under test are
   the protocol-level consequences of returning a backend at every transaction boundary — but it is not
   a measurement, and §8 D3 gives the owner a $4/month way to sidestep the question entirely (§4).
3. **The FTS parity work is identical for both candidates and is the actual difficulty** (§3). Both
   candidates ship `pg_trgm` and `pgroonga` (TencentDB's pgroonga is PostgreSQL-17-only), so the parity
   rewrite is the same job on either. The one genuine capability difference is `zhparser`, which
   **TencentDB has and Supabase does not** — not needed for substring parity, but the single FTS reason
   that could justify Candidate 2 (§3.5). Data volume is not the constraint: **ADR-RM-004 recorded the
   dataset as under 8 MB, measured 2026-07-26. RM-3 did NOT re-measure it** (§9 item 14) — every
   "under 10 MB" in this ADR is that prior figure with headroom, not a fresh measurement.

TencentDB is the better *engineering* answer on isolation and durability, and it is the only candidate
with a same-region private path to the Lighthouse. On this evidence it is not worth 2–9× the cost plus a
from-scratch CCN build for a dataset ADR-RM-004 measured at under 8 MB. **If the owner's priority is
sovereignty, in-region private networking, synchronous-standby HA, long backup retention, or
`zhparser`, Candidate 2 is defensible — but it should be chosen for one of those reasons, stated
plainly, not for performance or capacity, which no measurement here supports.**

---

## 3. Deliverables 1 & 2 — FTS parity, measured

### 3.1 The baseline is now a frozen, reusable, backend-agnostic fixture

`docs/evidence/rm2/corpus-parity.json` (sha `dad571e4…`, 17 queries, 200 documents) was a snapshot that
the test suite would silently regenerate if deleted. It is now a **frozen fixture**:

- The generator, the query set and both evidence files are pinned by hard-coded sha256 in
  `research-backend/tests/fixtures/corpus-fixture.ts`.
- The golden file is never written by tests. Missing or drifted ⇒ loud failure, and **both negative
  cases are actually tested** against temporary files (missing file → `FROZEN FIXTURE MISSING`; a single
  appended newline → `FROZEN FIXTURE DRIFT`; a byte-identical copy passes), not asserted "by
  construction".
- The corpus is additionally exported as `docs/evidence/rm2/corpus-fixture.json` so a **non-JavaScript**
  backend can be loaded with byte-identical input.
- A backend-agnostic harness (`runParity` / `diffParity`) drives any implementation and reports
  per-query `countMatch` / `idSetMatch` / `orderMatch` / `missing` / `unexpected`.
- The test suite proves the harness catches drift: reversed ordering, dropped hits, over-broad results
  and out-of-fixture URLs are each demonstrated to be detected.

**Honest limit on the freeze.** This guard stops *accidental* drift — a regenerated golden file, a stray
formatter, a merge that silently rewrites results. It cannot stop a *deliberate* re-freeze, because an
author who edits the evidence file can also edit the pinned constant in the same module. That is
intentional: re-freezing has to be possible. The audit trail is the git history, where the constant and
the evidence file necessarily change together in one reviewable diff.

The generated corpus reproduced `fixtureSha256 = 2e99eb33…` unchanged, so the extraction was faithful.

### 3.2 Divergence list — 17 frozen queries, PostgreSQL 16.10 and 17.3

| Strategy | Exact (IDs + order) | ID-set only | Divergent |
|---|---|---|---|
| `trgm_ilike` (per-column `ILIKE '%term%'`, AND-ed, `ORDER BY id`) | **17/17** | 0 | 0 |
| `pgroonga` (`&@`, PG 17.3 image) | **17/17** | 0 | 0 |
| `trgm_word_similarity` (`<%`) | **17/17** | 0 | 0 |
| `tsv_simple` (`to_tsvector('simple')`) | 16/17 | 0 | **1** |
| `tsv_english` | 16/17 | 0 | **1** |
| `trgm_similarity` (`%`) | 2/17 | 0 | **15** |

**The single tsvector divergence:** query `比亚迪 销量` — expected IDs 56–65, returned **nothing**.
Cause is visible in the token dump: `to_tsvector('simple', …)` on doc 56's snippet produces the single
token `'比亚迪新能源汽车1月销量与刀片电池产能'`. PostgreSQL's default parser emits **one token per
unbroken CJK run**, so `销量` is not a token and cannot match.

**`trgm_similarity` returning nothing 15/17 times is not evidence against pg_trgm.** The `%` operator
compares whole-string similarity, so a short term against a whole document always falls below the 0.3
threshold. It is reported for completeness; `<%` (`word_similarity`) is the operator that belongs in
this comparison. Presenting the `%` result as pg_trgm's verdict would be a straw man.

### 3.3 The frozen 17 flatter tsvector — the honest CJK picture

The fixture happens to place most CJK company names at whitespace boundaries, which is exactly the case
PostgreSQL's parser gets right by accident. Real research snippets are unsegmented. Probing terms that
sit *inside* an unbroken CJK run (counts out of the ILIKE ground truth):

| Term | ILIKE ground truth | `tsv_simple` | `trgm_word_similarity` | `pgroonga` |
|---|---|---|---|---|
| 销量 | 15 | **0** | 15 | 15 |
| 动力电池 | 15 | **0** | 15 | 15 |
| 装机量 | 15 | **0** | **0** | 15 |
| 先進製程 | 15 | 15 | 15 | 15 |
| 晶圓代工 | 15 | **0** | **0** | 15 |
| 光伏组件 | 10 | 10 | 10 | 10 |

**Read this carefully — it changes the ranking:**

- `tsvector` is **not viable** for this corpus. Its 16/17 on the frozen set is luck; on realistic
  unsegmented text it misses 4 of 6 probes entirely, and it misses them *silently* (zero rows, no error).
- `trgm_word_similarity` scored 17/17 on the frozen set but **also fails** on `装机量` and `晶圓代工`.
  It is a similarity operator with a threshold, not a substring matcher — it is not FTS5-equivalent.
- Only **`ILIKE '%term%'` backed by a `gin_trgm_ops` index** and **`pgroonga`** reproduce FTS5's trigram
  substring semantics on every probe.

### 3.4 Is the pg_trgm GIN index usable for CJK? Yes — measured

`show_trgm('宁德时代')` returns 5 hashed trigrams, so pg_trgm does handle multibyte input. With
`enable_seqscan=off` the planner produces a **Bitmap Index Scan on `corpus_trgm_title`** with
`Index Cond: (title ~~* '%宁德时代%')`. At 200 rows a sequential scan is simply cheaper, which is why
the default plan is a seq scan. The index is applicable; the corpus is just tiny.

### 3.5 Extension availability — verified per candidate

| Extension | Supabase | TencentDB ap-singapore |
|---|---|---|
| `pg_trgm` | **Present** — measured in image `public.ecr.aws/supabase/postgres@sha256:95d92e95…` (2026-07-26). Supabase has **no docs page** for it (`/docs/guides/database/extensions/pg_trgm` → HTTP 404, verified 2026-07-26) and does not enumerate its extensions. | **Supported on every major version**; 1.6 on v14–v18. Source: `https://www.tencentcloud.com/document/product/409/59367`, read 2026-07-26. |
| `pgroonga` | **Present** in the image, plus `pgroonga_database`; independently confirmed by the dedicated docs page `https://supabase.com/docs/guides/database/extensions/pgroonga` (read 2026-07-26), which states native Postgres FTS "is limited to alphabet and digit based languages". | **PostgreSQL 17 only** (4.0.6). Listed unsupported for v10–v16 **and v18**. Source: 409/59367, read 2026-07-26. |
| `zhparser` | **Absent** from the image; no Supabase page mentions it. | **Supported**, 2.2 on v12 and v14–v18. Source: 409/59367, read 2026-07-26. |

Honest limit on the Supabase row: the image evidence proves the **binaries ship**. It does not prove the
hosted platform permits `CREATE EXTENSION` for each on every plan — hosted availability is gated by a
Supabase allowlist that is not published. `pgroonga` is independently confirmed enableable on hosted
projects by its own docs page; `pg_trgm` rests on the image evidence.

**Consequence for RM-3B:** the parity rewrite is `ILIKE + gin_trgm_ops` (works on both candidates,
17/17 measured) with `pgroonga` as the upgrade path if CJK recall proves insufficient in production.
`tsvector` is ruled out by measurement. If Chinese word segmentation ever becomes a requirement,
`zhparser` exists **only on TencentDB** — that is the one genuine FTS capability difference between the
candidates, and it is not needed for substring parity.

---

## 4. Deliverable 3 — durable-queue compatibility, MEASURED

ADR-RM-005 §3 asserted from documentation that transaction mode breaks pg-boss (❌ session advisory
locks) and Graphile Worker (❌ LISTEN/NOTIFY). That table is now replaced by measurement.

**Setup, all local, all pinned:** PostgreSQL 16.10 (`sha256:38471f33…`); PgBouncer 1.24.1
(`sha256:3db3d722…`) in `pool_mode=session` (control) and `pool_mode=transaction`, the latter at
`default_pool_size=20` and again at `2` to force multiplexing. Libraries pinned: **`pg@8.16.3`,
`pg-boss@10.3.2`, `graphile-worker@0.16.6`**, Node 22.22.1.

### 4.1 Methodology correction, recorded because it changed the answer

The first run reported "named prepared statements work in transaction mode", which is false. With a
large pool and one idle client, PgBouncer hands the **same physical backend** back every time, so
session state appears to survive. Only a probe with **six concurrent clients** forces the pooler to
shuffle backends. Every session-state conclusion below comes from the concurrent probe. The
`default_pool_size=1` variant was tried first and was discarded: it deadlocked every probe that
legitimately needs two simultaneous open transactions, which is pool exhaustion, not a session-semantics
result.

### 4.2 Primitive behaviour

| Primitive | direct | session pool | **transaction pool** |
|---|---|---|---|
| LISTEN/NOTIFY | works | works | **silently dead** — `LISTEN` and `NOTIFY` both return success, notification never arrives, no error |
| Session advisory lock (`pg_advisory_lock`) | works | works | **silent misbehaviour** — A holds the lock and B's `pg_try_advisory_lock` *also* returns true; mutual exclusion is gone, no error |
| Transaction advisory lock (`pg_advisory_xact_lock`) | works | works | **works** |
| Named prepared statement (single idle client) | works | works | works *(artefact — see §4.1)* |
| Named prepared statement (**6 concurrent clients**) | works | works | **fails — `[26000] prepared statement "rm3_pN" does not exist`** |
| Temp table (**6 concurrent clients**) | works | works | **fails — `[42P01] relation "rm3_tN" does not exist`** |
| Session `SET` across transactions | works | works | works in this run *(see §7 — not proven safe)* |
| `FOR UPDATE SKIP LOCKED` | works | works | **works** |

Two failure *shapes* matter for operations: prepared statements and temp tables fail **loudly** with a
SQLSTATE, which a worker can crash on and alert; LISTEN/NOTIFY and session advisory locks fail
**silently**, which is far more dangerous — a queue built on them would appear healthy while losing its
mutual-exclusion guarantee.

### 4.3 What the libraries actually invoke (source audit)

- **pg-boss 10.3.2** — the only lock primitive in `src/` is `pg_advisory_xact_lock`
  (`plans.js` `advisoryLock()`, wrapped in `BEGIN; SET LOCAL lock_timeout …; COMMIT;`): a
  **transaction-scoped** lock, not a session one. No SQL `LISTEN`/`NOTIFY` is used for job delivery
  (`manager.js` `notify()` is an in-process EventEmitter call). No named `PREPARE`. Job fetching polls.
- **graphile-worker 0.16.6** — job fetching uses `FOR UPDATE SKIP LOCKED` (`sql/0000*.sql`). **No
  advisory locks anywhere.** Low-latency wake-up uses SQL `LISTEN`: `main.js` issues
  `LISTEN "jobs:insert"; LISTEN "worker:migrate";`. `pollInterval` is the fallback.

### 4.4 End-to-end library results — start, enqueue, consume

| Library | direct | session pool | **transaction pool (size 20)** | **transaction pool (size 2)** |
|---|---|---|---|---|
| pg-boss 10.3.2 | consumed | consumed | **consumed** | **consumed** |
| graphile-worker 0.16.6 | consumed | consumed | **consumed** | **consumed** |
| hand-rolled `FOR UPDATE SKIP LOCKED` | consumed | consumed | **consumed** | **consumed** |

The hand-rolled queue drained 24 jobs with 3 concurrent workers and lease/heartbeat semantics,
**exactly once, on every endpoint**.

### 4.5 The one thing transaction mode really costs: Graphile Worker's notify fast-path

Isolated by setting `pollInterval = 60_000` ms and observing for 20 s, so **only** a `LISTEN/NOTIFY`
wake-up could deliver the job:

| Endpoint | Job ran inside the 20 s window? |
|---|---|
| direct | **yes** — notification delivered |
| session pool | **yes** — notification delivered |
| transaction pool (20) | **no** — notify path dead |
| transaction pool (2) | **no** — notify path dead |

**Verdict, stated precisely:** transaction pooling does not *break* Graphile Worker. It silently
disables its low-latency wake-up and degrades it to polling latency. With a 1 s poll interval it works
fine; with a long poll interval, jobs sit idle for up to the poll interval with no error anywhere.

### 4.6 Corrected verdict on ADR-RM-005 §3

| ADR-RM-005 claim | Measured |
|---|---|
| pg-boss ❌ "session-level advisory lock fails" | **Wrong for v10.3.2.** pg-boss uses `pg_advisory_xact_lock` only, and consumed jobs successfully through transaction pooling. |
| Graphile Worker ❌ "explicitly unsupported" | **Overstated.** It consumed jobs through transaction pooling. What it loses is the `LISTEN` fast-path, silently. |
| hand-rolled `FOR UPDATE SKIP LOCKED` ✅ | **Confirmed**, including exactly-once under concurrency. |

**Honesty boundary — read before quoting any of this:** PgBouncer transaction mode is the reference
implementation of transaction pooling and is exactly what Supabase's *Dedicated Pooler* runs, but it is
**not Supavisor**, which is a separate Elixir implementation and is the only pooler available on
Supabase Free/Nano. These results are evidence about transaction-pooling **semantics**. They were not
measured against Supavisor, and not against TencentDB. Extrapolation to Supavisor is an inference.

---

## 5. Deliverable 4 — TencentDB PostgreSQL, ap-singapore

Every price below is a dated citation of a public pricing page. **No figure is carried over from
ADR-RM-001's pricing appendix**, whose CBS rate was already proven wrong by 3–7×. Currency: USD.

### 5.1 Pricing — read 2026-07-26 from `https://buy.intl.cloud.tencent.com/pricing/PostgreSQL` (Singapore, Zone 1, PostgreSQL, Primary Instance)

| Spec | PAYG T1 /hr | Monthly | Yearly |
|---|---|---|---|
| 1 core / 2 GiB | 0.14 | **48.96** | 587.52 |
| 2 core / 4 GiB | 0.28 | 97.92 | 1175.04 |
| 4 core / 8 GiB | 0.56 | 195.84 | 2350.08 |

Guangzhou 1C2G is 37.72/month on the same page — **Singapore is ~30% more; mainland figures must not be
substituted.** The calculator's "Reference Price" table does **not** update when the region changes and
keeps showing Guangzhou values; anyone eyeballing it will under-budget by ~30%.

| Item | Value | Source, read 2026-07-26 |
|---|---|---|
| Storage unit price, Singapore | **Not published** — the Disk Price tab renders `--` for every disk type when Singapore is selected | buy.intl.cloud.tencent.com/pricing/PostgreSQL |
| Storage, **derived** | 1C2G + 100 GB = 65.96/mo and 2C4G + 100 GB = 114.92/mo ⇒ 17.00 per 100 GB/mo = **0.17/GB/mo**. This is arithmetic from two calculator totals, **not a printed number.** | same calculator |
| Backup free quota | 100% of storage space | tencentcloud.com/document/product/409/55351 |
| Backup overage, outside mainland | 0.000133 /GB/hour | 409/55351 |
| Traffic | "currently free" | 409/39560 |
| HA multiplier | **None — there is no cheaper SKU.** Only "High-Availability Edition" (dual-node) is sold; the listed price *is* the two-node price | 409/40724, 409/43453, calculator UI |

**Smallest sensible production configuration: 1C2G + the 10 GB storage floor.** The 10 GB floor is
**measured**, not cited: `DescribeClasses` returns `pg.it.small2` with `MinStorage: 10`. The instance
price of **48.96/month is cited** (page above, read 2026-07-26). The **1.70 storage component is derived
arithmetic and must never be quoted as a published rate** — Tencent publishes no Singapore storage price
at all. Adding them gives ≈**50.66/month before CCN**, and CCN is unresolved by up to 43.80 (§5.3), so
the honest figure for this configuration is the **range in §5.5, not the 50.66 low end**.

### 5.2 Backup, HA, RPO/RTO

- Full backup daily at 01:00; incremental xlog roughly every 15 minutes or every 60 files (409/34628, read 2026-07-26).
- Automatic retention default 7 days, configurable **7–1830 days** (409/46146, read 2026-07-26). Backups cannot be
  disabled entirely.
- **PITR supported**, but **no numeric PITR window is published anywhere** — only "within traceable log
  backup range" (409/72099, read 2026-07-26).
- HA is the *only* architecture: one primary + one standby, **synchronous replication by default**,
  failover "in seconds" (tencentcloud.com/products/postgres, read 2026-07-26). Private IP is unchanged across failover
  (409/34626, read 2026-07-26). Cross-AZ standby selectable.
- **Tencent publishes no RPO and no RTO for this product.** The product SLA page (409/30979, read 2026-07-26) carries no
  terms of its own. The umbrella agreement (301/62706, read 2026-07-26) states: *"The Service
  Availability of the Services provided by Tencent Cloud shall not be less than 99.95%."* with service
  credits of 15% / 30% / 100% of monthly fees at the 99%, 95% and sub-95% tiers. PostgreSQL is not named
  individually in that agreement. "Failover in seconds" is marketing copy, not an SLA commitment.

### 5.3 Connectivity — the sharpest finding

**TencentDB PostgreSQL in Singapore has no public network endpoint.** Quoted from
`https://www.tencentcloud.com/document/product/409/67590` (read 2026-07-26): *"Currently, only the
following regions support public network connection: Beijing, Chengdu, Guangzhou, Hong Kong (China),
Nanjing, Shanghai, Tokyo, and Silicon Valley."* Singapore is absent from that list and from the second,
shorter list in 409/34626. In ap-singapore this is a **VPC-only** database. Network type is immutable
after purchase.

**The Lighthouse cannot reach it without CCN.** Lighthouse instances have no VPC connectivity by
default; *"their interconnection needs to be implemented by associating a CCN instance"*
(1103/41396). Steps: Lighthouse console → Interconnection → Associate CCN Instance → approve in the CCN
console **within 7 days** → verify routes. Restrictions: one CCN per VPC; no cross-MLC-border for
Lighthouse; **CIDR conflicts invalidate routes**; the application expires unapproved after 7 days. The
Lighthouse side is free; CCN itself bills.

**Measured account state (read-only `tccli Describe*`):**

- **Zero** TencentDB PostgreSQL instances in ap-singapore — greenfield.
- **Zero** CCN instances in the account — CCN must be built from scratch.
- The only VPC in ap-singapore is `vpc-nzcqgmwt` "daoportal-prod" `10.60.0.0/16`, belonging to a
  **different product**, with its only subnet in ap-singapore-2. Reusing it would repeat exactly the
  product-boundary error the owner just rejected, so **a clean provision needs a new VPC and subnet, not
  just a database.**
- Lighthouse `lhins-hok407rj` "OsborN Studio" is in **ap-singapore-3**, private `10.3.0.9`. No overlap
  with `10.60.0.0/16`, so a CCN association would not be invalidated by a conflict between *those two
  ranges*. (Observation of two ranges, not a route-table validation — that needs a CCN to exist.)
- Zone availability, resolving a documentation ambiguity: `ap-singapore-1` is **SUPPORTMODIFYONLY**;
  zones **2, 3, 4 are AVAILABLE**. No Singapore zone supports IPv6 for this product.
- Major versions available: 11–18 (16 → `v16.14_r1.27`, 17 → `v17.10_r1.20`, 18 → `v18.4_r1.11`).

**CCN cost, and an unresolved question.** From `https://buy.intl.cloud.tencent.com/pricing/ccn`
(read 2026-07-26): same-region bandwidth ≤5 Gbps is free; intra-region cross-VPC inbound traffic is
free. The real line item is the **connected network instance fee: 0.06 USD/instance/hour outside the
Chinese mainland**, and *"The VPC where Tencent Cloud Lighthouse is located is not included"* — so the
Lighthouse VPC is free and the database VPC counts as one instance. The page also advertises *"a free
quota of two network connection instances until 00:00:00, April 1, 2026."*

⚠️ **That date is nearly four months in the past and the page still presents the quota as current.** If
the quota still applies, the private link costs **$0/month**. If it has genuinely lapsed, one connected
instance is **≈$43.80/month** — roughly 90% of the cost of the database itself. **This must be confirmed
with Tencent before Candidate 2 can be costed.** Cross-region pricing involving Singapore is not
published at all: *"please contact your sales rep."*

### 5.4 Scaling

All figures in this subsection read 2026-07-26. 1C2G up to 156C/960GiB; storage 10–8,000 GB
(16,000 in select zones), 10 GB increments; max connections
2,048–40,000 by spec (409/43453, read 2026-07-26). Resize changes spec **and** storage in one dialog and completes via a
primary/standby switch that causes *"an instantaneous disconnection"*, schedulable into a maintenance
window. Single-node → HA is not applicable: only the HA edition is sold.

### 5.5 TencentDB monthly total

| Line | Low | High |
|---|---|---|
| 1C2G HA instance | 48.96 | 48.96 |
| 10 GB storage (derived 0.17/GB/mo) | 1.70 | 1.70 |
| CCN connected instance | 0.00 *(if the free quota holds)* | 43.80 |
| Backup within free quota | 0.00 | 0.00 |
| **Total / month** | **≈ 50.66** | **≈ 94.46** |

**Quote the range, not the low end.** The $48.96 instance price is a dated citation; the $1.70 storage
is derived arithmetic (Tencent publishes no Singapore storage rate); the $0–$43.80 CCN line is
genuinely unresolved. Anyone repeating a single TencentDB number should repeat
**"US$50.66–94.46/month, of which one line item is unconfirmed"**.

---

## 6. Deliverable 5 — a new separate Supabase project

All rows read 2026-07-26.

### 6.1 Plans and how a *separate* project is billed

| Plan | Monthly | Included | Source |
|---|---|---|---|
| Free | $0 | 500 MB database, 500 MB RAM, shared CPU (Nano) | supabase.com/pricing |
| Pro | $25 | 8 GB disk/project + $10 compute credits | supabase.com/pricing |
| Team | $599 | 8 GB disk/project + $10 compute credits | supabase.com/pricing |

The billing model is decisive, and it is documented explicitly at
`https://supabase.com/docs/guides/platform/billing-faq`: *"Each organization only has a single
subscription with a single plan"*, and *"Each paid organization comes with $10 in Compute Credits to
cover one project on the default compute size. Additional projects start at ~$10 a month (billed
hourly)."* The pricing page gives the worked example: a Pro org with two Micro projects costs
$25 + $10 + $10 − $10 = **$35/month**.

**So the marginal cost of a new separate project inside an existing paid organisation is ≈US$10/month,
not a second $25 plan fee.** A brand-new organisation on Pro would be $25/month.

Compute add-on prices (`/docs/guides/platform/compute-and-disk`, `/manage-your-usage/compute`):
Nano $0 · Micro $0.01344/hr ≈$10 · Small $0.0206/hr ≈$15 · Medium $0.0822/hr ≈$60 · Large ≈$110.
Disk beyond the included 8 GB: **$0.125/GB**.

**A new *Free* project is not a viable host for this workload**, for four separately-cited reasons:
*"Free projects are paused after 1 week of inactivity. Limit of 2 active projects."* (pricing page);
Free has **no backups at all** — *"we recommend that free tier plan projects regularly export their
data"* (`/docs/guides/platform/backups`); the IPv4 add-on is Pro+ only; and the Dedicated Pooler
requires Micro compute or above.

### 6.2 Connection budget — the number that matters

Official table, `https://supabase.com/docs/guides/platform/compute-and-disk`, **read 2026-07-26**:

| Size | Memory | Max DB size | **Direct max connections** | **Pooler max client connections** |
|---|---|---|---|---|
| Nano | ≤0.5 GB | 500 MB | 60 | 200 |
| **Micro** | 1 GB | 10 GB | **60** | **200** |
| Small | 2 GB | 50 GB | 90 | 400 |
| Medium | 4 GB | 100 GB | 120 | 600 |
| Large | 8 GB | 200 GB | 160 | 800 |

Guidance from `/docs/guides/database/connection-management` (read 2026-07-26): *"if you are heavily using the PostgREST
database API, you should be conscientious about raising your pool size past 40% of the Database Max
Connections."*

**Quantified for this decision:** on a dedicated Micro project the research backend would be the *only*
consumer of 60 direct / 200 pooler connections. RM-3's worker needs a bounded handful — the harness in
§4 drained 24 jobs with three workers on a pool of six. The connection budget is not a constraint at
this scale, and — the point of a separate project — it is **not shared with `portal-v2`**.

### 6.3 The IPv6 constraint carries over, and it is cheap to live with

`/docs/guides/database/connecting-to-postgres` (read 2026-07-26): *"Direct connections are on IPv6, or on IPv4 if the
project has the IPv4 add-on."* The direct endpoint `db.[ref].supabase.co:5432` is IPv6. Both Supavisor
modes — session (5432) and transaction (6543) — *"Always uses an IPv4 address"*
(`/docs/guides/platform/ipv4-address`, read 2026-07-26).

The Lighthouse has no IPv6 (established in ADR-RM-005, and `tccli` confirms no Singapore zone supports
IPv6 for TencentDB either). **A new project faces exactly the same pooler-mode question.** Three
quantified options:

| Option | Cost | Consequence |
|---|---|---|
| Pooler, **session mode** (5432) | no separate charge documented | Full session semantics. Any queue library works. Supabase documents session mode as the recommended alternative to a direct connection "when connecting from an IPv4-only network" (`/docs/guides/database/connecting-to-postgres`, read 2026-07-26) — which is exactly the Lighthouse's situation. |
| Pooler, **transaction mode** (6543) | no separate charge documented | Cost is now precise **for PgBouncer transaction pooling** (§4): pg-boss works; Graphile Worker works but silently loses its notify fast-path; hand-rolled works. **Carrying this to Supavisor is an inference — Supavisor was never tested.** |
| **IPv4 add-on** + direct connection | **$4/month** ($0.0055/hr, `/docs/guides/platform/manage-your-usage/ipv4`, read 2026-07-26), Pro+ only, **not covered by the Spend Cap** | Restores direct connections and removes the pooler question entirely. Not dual-stack: enabling it *swaps* the AAAA record for an A record, with brief downtime during DNS propagation. |

**No Supabase page read on 2026-07-26 prices either pooler as a separate line item**, and none was found
that does. "No separate charge documented" is therefore the honest wording — it is the absence of a
price, not a cited $0.

**If the owner does not want to rely on the Supavisor inference at all, D3 buys it out for $4/month.**
That is the cheapest way to convert the one remaining inference in this ADR into a non-question.

Documented state of transaction mode: *"Transaction mode does not support prepared statements. To avoid
errors, turn off prepared statements for your connection library."*
(`/docs/guides/database/connecting-to-postgres`, read 2026-07-26). Supabase does **not** document LISTEN/NOTIFY, session
advisory locks or temp tables as unsupported — §4 measures those directly instead of relying on docs.
The documented remedy for prepared statements is the **Dedicated Pooler** (PgBouncer, co-located,
Micro+): *"Full support for prepared statements, not available in Supavisor transaction mode."*
(`supabase.com/features/dedicated-poolers`, read 2026-07-26).

### 6.4 Region and backups

`ap-southeast-1 (Singapore)` is available for new projects (`/docs/guides/platform/regions`, read 2026-07-26) — the same
region as the Lighthouse, and ADR-RM-005 already measured 8–10 ms pooler TCP connect from the Lighthouse
to `aws-*-ap-southeast-1.pooler.supabase.com`.

Backups (`/docs/guides/platform/backups`, read 2026-07-26): Free — **none**. Pro — last 7 days of daily backups. Team —
14 days. Enterprise — up to 30. PITR replaces daily backups when enabled, at 7/14/28-day retention.
⚠️ The pricing page quotes PITR at "$100/month per 7 days retention" while the backups doc gives an
hourly range of $0.137–$0.55; $0.137 × 730 ≈ $100 reconciles the 7-day tier but the higher tiers do not
cleanly. Cite the pricing page for 7 days and treat the rest as unresolved.

### 6.5 Supabase monthly total

| Line | Cost |
|---|---|
| New project in the **existing paid org**, Micro compute | **$10.00** |
| New project in a **brand-new** Pro org | $25.00 (plan) + $10 (compute) − $10 (credit) = **$25.00** |
| Optional IPv4 add-on (only if direct connections are wanted) | +$4.00 |
| Storage — dataset is <10 MB, far inside the included 8 GB | $0.00 |
| Backups on Pro (7 days daily) | included |

---

## 7. Side by side

**How to read this table.** Rows are marked with their evidence class. **[M]** = measured in this work
(`docs/evidence/rm3/*.json` or the test suite). **[C]** = cited from a dated source. **[I]** = inference
or architectural reasoning, not measured. Nothing about TencentDB's *runtime* behaviour is [M] —
no TencentDB instance was ever contacted.

| Dimension | Candidate 1 — new separate Supabase project | Candidate 2 — TencentDB ap-singapore |
|---|---|---|
| **Monthly cost** **[C]** + derived | **$10** (same org) / $25 (new org) / +$4 IPv4 | **$50.66 – $94.46** (storage derived; CCN quota unresolved) |
| Ratio vs Candidate 1 | 1× | **2×–9×**, depending on D2 (same org vs new org) and the CCN question |
| Durability bought for that price **[C]** | single compute instance; Pro = 7 days of daily backups; no SLA figure in the pages read | dual-node HA, synchronous standby, 99.95% availability SLA with service credits, 7–1830 day retention. **This is real extra durability, not padding** |
| Product isolation: separate DB, connection budget, permission boundary, failure domain | **Yes [C]** — own compute instance, own 60/200 budget | **Yes [I]** — fully dedicated by construction |
| Shared with other products | billing org only | nothing (but needs a **new VPC**, since the only ap-singapore VPC belongs to DaoPlatform) |
| Network path from Lighthouse | public pooler, same region, **8–10 ms [M] by ADR-RM-005 — but against a DIFFERENT project, not a new one** | private, in-region **[C]** — requires building CCN from zero **[M]**: zero CCN instances exist; latency unmeasurable until provisioned |
| Direct (non-pooled) connections | IPv6-only unless +$4/mo IPv4 | native private, no pooler at all |
| Queue library freedom | **[M]** against PgBouncer transaction mode: pg-boss ✅, Graphile Worker ✅ minus its notify fast-path, hand-rolled ✅. **[I]** that this carries to Supavisor. Session mode: everything | **[I]** everything, because there is no pooler in the path — architectural reasoning, **not measured**: no queue library was ever run against TencentDB |
| Backups **[C]** | Pro: 7 days daily; **Free: none** | daily + xlog ~15 min, retention 7–1830 days |
| Published RPO/RTO | not published | **not published**; 99.95% availability SLA with service credits |
| FTS: `pg_trgm` | present (measured in image) | 1.6 on v14–v18 (documented) |
| FTS: `pgroonga` | present (measured + documented) | **v17 only** |
| FTS: `zhparser` | **absent** | present — the one real capability difference |
| New operational surface | none — same console, same vendor | new VPC, new subnet, new CCN, patching, monitoring, backup verification |
| Time to first working database **[I]** | minutes | days — CCN association needs manual approval within a 7-day window **[C]** |

**Why Candidate 1 wins:** it satisfies every isolation requirement the owner actually stated — separate
business database, separate connection budget, separate permission boundary, separate failure domain —
at 2×–9× lower cost, with zero new operational surface and no new vendor. What it gives up is real and
should be named: **synchronous-standby HA, a 99.95% SLA, long backup retention, a private network path,
and `zhparser`.** For a sub-10 MB research corpus behind a queue that can be re-run, that trade is
worth taking. For a system of record, it would not be.

**When Candidate 2 would be right, stated fairly:** if the owner values a private in-region network path,
provider sovereignty, synchronous-standby HA, multi-year backup retention, or Chinese word segmentation
(`zhparser`) more than the $25–$84/month delta. Those are all legitimate reasons and three of them are
capabilities Candidate 1 simply does not have. Performance and capacity are **not** legitimate reasons
here — no measurement in this work supports a capacity argument at this data size.

---

## 8. Owner decisions and implementation disposition

- [x] **D1. Candidate 1.** A new, separate Supabase project was selected and provisioned in Singapore.
- [x] **D2. Same paid organisation.** `OsbornModel Research` is in `Gilbert Business Pro`, with a Micro
      compute add-on of **US$10/month**. Only billing is shared; database, connection, permission and
      failure domains remain separate.
- [x] **D3. Shared Supavisor transaction mode for runtime.** Runtime uses port 6543 with unnamed
      parameterized queries and a bounded 20-connection role. Migration/admin uses the session endpoint
      on 5432 with a separate role limited to two connections. TLS CA verification and server-side SSL
      enforcement are mandatory; plaintext connections were explicitly rejected after enforcement.
- [x] **D4. Hand-rolled `FOR UPDATE SKIP LOCKED` queue.** The alternatives considered were:
      - *Hand-rolled `FOR UPDATE SKIP LOCKED`* — selected. The live gate partitioned 24 jobs across
        three workers exactly once; the subsequent two-hour run covered 3,150 submissions, bounded
        retry/cancel, 52 forced reconnects and cleanup with zero duplicates or errors.
      - *pg-boss 10.3.2* — passed its isolated live Supavisor enqueue/consume gate, but was not selected;
        owning the existing lease/fencing semantics avoids a second queue model.
      - *Graphile Worker 0.16.6* — rejected. Its isolated live job did not complete inside the acceptance
        window and the explicit 60-second-poll probe confirmed the `LISTEN` fast-path was unavailable.
- [x] **D5. Ownership confirmed.** `closdssdyuahxomxacju` belongs to OsbornModel's `portal-v2`; Research
      remains separate because it is a distinct workload/security/failure-domain boundary, not because
      it is a different product.
- [x] **D6. Not applicable.** Candidate 2 was not purchased, so the Tencent CCN price question does not
      gate this implementation.
- [x] **D7. Independent restore required.** A PostgreSQL 17 data-only dump was restored into an
      independent local database; all six table counts and logical digests plus the `corpus_docs`
      identity sequence matched before production cutover.

---

## 9. Pre-implementation measurement limits (historical)

This section records what the 2026-07-26 comparison could not establish. Items 1, 9, 11 and 14 were
subsequently closed for the selected implementation by the dated live evidence in `docs/evidence/rm3/`; the remaining TencentDB
and equivalent-capability cost limits stay historical because Candidate 2 was not provisioned.

1. **Supavisor itself.** All pooling evidence is PgBouncer 1.24.1. Supavisor is a separate Elixir
   implementation and is the only pooler on Free/Nano. Extrapolation is an inference, labelled as such.
2. **TencentDB behaviour of any kind.** No instance exists and none was created. Every TencentDB
   statement is a dated documentation citation or a read-only `Describe*` result. No query, no latency,
   no queue library, no FTS test ran against TencentDB.
3. **Real Lighthouse → database latency for either candidate.** ADR-RM-005's 8–10 ms pooler figure is a
   TCP connect measurement to a *different* Supabase project, not to a new one. TencentDB latency cannot
   be measured without provisioning.
4. **TencentDB price via the Tencent API.** `InquiryPriceCreateDBInstances` is read-only but is not a
   `Describe*` call, and the task authorised `Describe*` only, so it was not run. Consequently no price
   here is API-measured; all are dated page citations.
5. **Whether the CCN two-instance free quota is still in force** — the page advertises an expiry date
   four months past and appears not to have been updated. $0 vs $43.80/month.
6. **Whether a Lighthouse can actually reach TencentDB for *PostgreSQL* over CCN.** Tencent's Lighthouse
   interconnection doc names CVM, TencentDB for MySQL and TencentDB for Redis with worked examples;
   PostgreSQL is covered only by a generic "TencentDB — Yes" row. Low risk, still an inference.
7. **TencentDB's PITR window in hours or days.** Never stated; only "within traceable log backup range".
8. **TencentDB storage unit price.** The Singapore disk-price tab renders `--`. The 0.17/GB/month figure
   is arithmetic derived from two calculator totals, not a published rate.
9. **Whether Supabase's hosted allowlist permits `CREATE EXTENSION pg_trgm`.** The binary is measured
   present in the official image; hosted availability is gated by an unpublished allowlist and there is
   no Supabase docs page for pg_trgm (404 verified). `pgroonga` *is* documented.
10. **Whether Supavisor has shipped named-prepared-statement support in transaction mode.** Search
    results hinted at it; three current Supabase pages contradict it. The documented answer is "no".
11. **Long-running queue behaviour.** The libraries were measured for start / enqueue / consume over
    tens of seconds. Multi-hour operation, cron scheduling, maintenance jobs and failure recovery under
    sustained pooled contention were **not** measured.
12. **Session `SET` under transaction pooling.** It happened to survive in this run and is reported as
    such. That is one observation, not proof of safety — the same trap as §4.1. Do not build on it.
13. **Connection-contention load testing against any real Supabase project.** Not attempted; it would
    require pressurising a live project.
14. **The production dataset size.** Every "under 10 MB" in this ADR traces to ADR-RM-004, which recorded
    it as under 8 MB on 2026-07-26. RM-3 did **not** re-measure it — doing so means reading the live
    database, which this work deliberately did not touch. If that figure is stale, the capacity argument
    in §7 weakens and should be re-run before RM-3B.
15. **Equivalent-capability costing.** The $10-vs-$50.66 comparison is *not* like-for-like: TencentDB's
    price includes synchronous-standby HA and a 99.95% SLA that Supabase Micro does not offer. No attempt
    was made to price a Supabase configuration with matching durability, because Supabase does not sell
    synchronous standby at all. The comparison is "what each vendor's smallest sensible production
    offering costs", not "what the same guarantees cost".
16. **Whether pg-boss degrades under sustained pooled contention.** It consumed on every endpoint with no
    measured degradation, which is an absence of evidence over a short healthy run, not evidence of
    absence. The same caveat applies to the hand-rolled queue's "exactly once": 24 jobs on a healthy path
    with no crash, no lease expiry and no retry were exercised.
