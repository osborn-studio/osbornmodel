# ADR-RM-001 Pricing Appendix — Tencent Cloud ap-singapore (live capture 2026-07-26)

- Status: Companion to [ADR-RM-001](./ADR-RM-001-runtime-platform.md). Inputs to the
  US$30/month ceiling and the two cost scenarios; **re-verified at Owner Gate B1
  before any money is committed.**
- Date accessed: **2026-07-26 (UTC)** for every line item below.
- Region: **ap-singapore (Southeast Asia · Singapore)**, Zone 1 where a zone applies.

## Currency / FX assumption

Tencent Cloud's **international** site (`intl.cloud.tencent.com` and
`tencentcloud.com`) publishes and **bills ap-singapore in USD**. Every figure below is
read directly from those USD pages — **no FX conversion is applied.** The mainland
console (`cloud.tencent.com`) bills in CNY (≈7.2 CNY/USD as of the access date); it is
**not** used here because ap-singapore is served by the international USD site. If the
account used for provisioning turns out to be a mainland CNY billing account, all
figures below must be re-derived from the CNY pages at Gate B1 (this is a named risk,
not an assumption baked into the totals).

## Line items (each with source URL + date-accessed)

Prices are published list prices on the access date; they are inputs to a ceiling,
not a contract.

### CVM (Cloud Virtual Machine) — Standard S-series, ap-singapore

Source: `https://intl.cloud.tencent.com/pricing/cvm` (region **Singapore**, Zone 1;
live pricing table), accessed 2026-07-26. CVM price is CPU+MEM only (excludes disk,
image, bandwidth).

| Model | Spec | PAYG (USD/hr) | Monthly list¹ (USD/mo) | 1-month subscription (USD/mo) | 1-year (USD total → USD/mo) |
|---|---|---|---|---|---|
| **S5.MEDIUM2** | **2C2G** | 0.03 | **17.50** | **13.48** | 134.40 → **11.20** |
| **S5.MEDIUM4** | **2C4G** | 0.06 | **35.00** | **26.95** | 268.80 → **22.40** |
| SA2.MEDIUM2 (AMD alt) | 2C2G | 0.02 | 12.15 | 9.36 | 93.31 → 7.78 |
| SA2.MEDIUM4 (AMD alt) | 2C4G | 0.04 | 24.31 | 18.72 | 186.70 → 15.56 |

¹ "Monthly list" is Tencent's pay-as-you-go **monthly cap** (the most you pay running
PAYG for a full month; the raw hourly×730 would be higher — e.g. 0.06×730 = $43.8 —
but the monthly list caps it at $35). Subscription (1-month / 1-year prepaid) is
cheaper than PAYG.

### CBS (Cloud Block Storage) — dedicated SSD data disk, ap-singapore

Source: `https://intl.cloud.tencent.com/pricing/cbs/overview` (Southeast Asia ·
Singapore row), accessed 2026-07-26.

| Disk type | Monthly subscription (USD/GiB/mo) | 20 GB/mo | 50 GB/mo |
|---|---|---|---|
| Premium Cloud Disk | 0.05 | 1.00 | 2.50 |
| **Balanced SSD (recommended)** | **0.11** | **2.20** | **5.50** |
| Cloud SSD | 0.18 | 3.60 | 9.00 |
| Enhanced SSD | 0.22 | 4.40 | 11.00 |

- Balanced SSD is the recommended data-disk tier: real SSD performance for an ~8 MB
  SQLite WAL DB at a low price. 20 GB gives large headroom over today's footprint.
- **CBS snapshot** (Singapore): **0.0182 USD/GiB/mo** → 20 GB ≈ **0.36 USD/mo**
  (source: same CBS overview page, "Data Backup Point / Snapshot" table).

### EIP / Public network bandwidth, ap-singapore

Source: `https://www.tencentcloud.com/document/product/213/39743` (Public Network
Fee), Singapore column, accessed 2026-07-26. (The interactive `/pricing/eip` page
required login and could not be read anonymously — see "Pages not fetched" — so the
authoritative Public Network Fee **documentation** was used instead.)

| Billing mode | Singapore price | Chosen? |
|---|---|---|
| **Bill-by-traffic** | **0.081 USD/GB** | ✅ chosen — low egress workload |
| Fixed bandwidth pkg ≤5 Mbps | 3.40 USD/Mbps/mo | ✗ overkill for this traffic |
| Fixed bandwidth pkg >5 Mbps | 11.83 USD/Mbps/mo | ✗ |

- Bill-by-traffic is correct for this workload: the backend's egress is small (report
  HTML to the Vercel BFF; provider calls are mostly ingress). Estimate **~10 GB/mo
  egress → ~0.81 USD/mo**. A fixed 5 Mbps package would be $3.40/mo minimum — dearer
  and unnecessary.
- EIP address itself: the Public Network Fee doc lists **no idle/resource fee**; an
  EIP bound to a running CVM incurs only the bandwidth/traffic charge above. Verify at
  B1 (unbound EIPs can accrue an idle fee on some Tencent plans).

### COS (Cloud Object Storage) — encrypted backup bucket, ap-singapore

Source: `https://intl.cloud.tencent.com/pricing/cos` (region **Singapore**), accessed
2026-07-26.

| Item | Singapore price | Backup impact |
|---|---|---|
| STANDARD storage | 0.016 USD/GB/mo | Backups are ~8 MB each; even 1 GB retained ≈ $0.016/mo |
| Read requests | 0.002 USD/10,000 | negligible |
| Write requests | 0.002 USD/10,000 | negligible |
| Public downstream traffic | 0.10 USD/GB | only on restore-download; rare |

- **COS backup total ≈ 0.05 USD/mo** (small storage + trivial request count).

### SSM (Secrets Manager) — pay-as-you-go, Region 2 (includes Singapore)

Source: `https://intl.cloud.tencent.com/pricing/ssm` (pay-as-you-go section),
accessed 2026-07-26.

| Item | Price | This deployment |
|---|---|---|
| Credential storage | 0.40 USD/credential/mo | ~7 credentials (backend bearer + LLM×2 + search×3-4) ≈ $2.80/mo |
| API calls | 0.05 USD/10,000 calls | runtime reads are infrequent (startup + rotation) → negligible |

- **SSM total ≈ 3.00 USD/mo** budgeted (7 credentials + margin). **Caveat:** SSM
  encrypts via **KMS**, which can add a small CMK charge (~$1/mo) not captured on the
  SSM page; flagged for B1 verification. The prepaid "Enterprise Edition" ($529/mo
  Region 2) is **not** used — pay-as-you-go is correct for a single-owner deployment.

### CLS (Cloud Log Service) — pay-as-you-go, Asia Pacific (includes Singapore)

Source: `https://intl.cloud.tencent.com/pricing/cls` (Asia Pacific · Singapore row),
accessed 2026-07-26.

| Item | Singapore price |
|---|---|
| Log write traffic | 0.032 USD/GB |
| Standard index traffic | 0.066 USD/GB |
| Standard index storage | 0.00243 USD/GB/day |
| Standard log storage | 0.00243 USD/GB/day |
| Service request | 0.028 USD/1M requests/day |

- Log volume is small (a single low-traffic backend). With ~1 GB/mo indexed and short
  (7-day) retention, **CLS total ≈ 1.50 USD/mo** budgeted (generous). Retention is the
  cost lever; keep it short.

### Cloud Monitor

- Tencent **Cloud Monitor** basic metrics/alarms are on a free tier for standard CVM
  metrics. **Budgeted at $0.** **Not independently fetched live** (see "Pages not
  fetched") — treat the $0 as an assumption to confirm at B1; even the paid tier for a
  single host is small and inside the ceiling headroom.

## Cost scenarios vs the US$30/month ceiling

"Non-CVM stack" = CBS Balanced SSD 20 GB ($2.20) + CBS snapshot ($0.36) + EIP traffic
~10 GB ($0.81) + COS backups ($0.05) + SSM ($3.00) + CLS ($1.50) + Cloud Monitor
($0.00) = **$7.92/mo**.

### Scenario A — REUSE `ubuntu-z1Ze` (no new CVM line)

Only the incremental non-CVM stack is charged (the CVM already exists and runs the
owner's current workload; the backend adds a dedicated CBS disk + EIP traffic + SSM +
CLS + COS on top).

| Line item | Monthly (USD) |
|---|---|
| CBS Balanced SSD 20 GB | 2.20 |
| CBS snapshot 20 GB | 0.36 |
| EIP bill-by-traffic (~10 GB) | 0.81 |
| COS backups | 0.05 |
| SSM (~7 credentials) | 3.00 |
| CLS (~1 GB/mo, 7-day) | 1.50 |
| Cloud Monitor | 0.00 |
| **TOTAL (reuse)** | **≈ 7.92** |

**Verdict: ≈ US$8/month — UNDER US$30.** ✅ (Could be ~$7 if the existing box already
has an EIP+bandwidth package absorbing the egress.) **Cheapest path — but valid only
if the reuse verification checklist in ADR-RM-001 is all-YES.**

### Scenario B — NEW CVM, full stack

| Config | CVM line (USD/mo) | + Non-CVM stack | TOTAL (USD/mo) | vs $30 |
|---|---|---|---|---|
| **2C2G S5** PAYG monthly-list | 17.50 | 7.92 | **25.42** | **UNDER** ✅ |
| **2C2G S5** 1-month subscription | 13.48 | 7.92 | **21.40** | **UNDER** ✅ |
| **2C2G S5** 1-year prepay | 11.20 | 7.92 | **19.12** | **UNDER** ✅ |
| **2C4G S5** PAYG monthly-list | 35.00 | 7.92 | **42.92** | **OVER** ❌ |
| **2C4G S5** 1-month subscription | 26.95 | 7.92 | **34.87** | **OVER** ❌ |
| **2C4G S5** 1-year prepay | 22.40 | 7.92 | **30.32** | **OVER** ❌ (by $0.32) |
| 2C4G **SA2 (AMD)** 1-month sub | 18.72 | 7.92 | 26.64 | UNDER ✅ |
| 2C4G **SA2 (AMD)** 1-year prepay | 15.56 | 7.92 | 23.48 | UNDER ✅ |

**Verdicts:**

- **New CVM 2C2G (S5): UNDER US$30 in every billing mode (~$19-25/mo).** ✅ This is the
  recommended new-provision spec.
- **New CVM 2C4G (S5): OVER US$30 in every billing mode**, including annual prepay
  ($30.32, marginally over). ❌ Choosing S5 2C4G **triggers the ADR-RM-001 STOP rule**
  and requires explicit owner re-approval at Gate B1.
- **If 4 GB RAM is wanted within budget:** the **SA2 (AMD) 2C4G** family fits under
  US$30 on 1-month subscription ($26.64) or annual ($23.48) — a documented cost-down
  path, subject to SA2 availability in ap-singapore at B1.

## Pages not fetched / gaps (recorded honestly)

- **`/pricing/eip` interactive page** returned "Page not found. Please log in" to an
  anonymous fetch. **Mitigation:** bandwidth/traffic figures were taken from the
  authoritative **Public Network Fee documentation**
  (`tencentcloud.com/document/product/213/39743`, Singapore column) instead — not a
  gap in the number, only in which page served it.
- **Cloud Monitor pricing** was **not** read live; the $0 free-tier basic-metrics
  figure is an assumption to confirm at B1. Even a paid single-host tier is small and
  inside ceiling headroom.
- **KMS charge for SSM** (CMK ~$1/mo) is **not** on the SSM page and was **not**
  separately fetched; flagged for B1.
- **TCR (container registry)** storage/pull cost was **not** priced separately; for a
  single small image with infrequent pulls it is negligible-to-free-tier, but confirm
  at B1.
- All CVM/CBS/COS/SSM/CLS numbers above **were** read live from the pages cited on
  2026-07-26; the interactive tables render only after selecting region/zone, which
  was done for Singapore.

## Re-verification rule

Every figure here is re-checked at Owner Gate B1 before provisioning. A >25% adverse
change in any component reopens the ADR-RM-001 cost-ceiling section only. If the
priced total for the chosen configuration exceeds US$30/month, **STOP for owner
re-approval** (ADR-RM-001 STOP rule).
