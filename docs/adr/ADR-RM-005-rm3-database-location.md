# ADR-RM-005: RM-3 数据库落点 —— 复用 Supabase Postgres vs 新开 TencentDB

**日期:** 2026-07-26 · **状态:** **已裁决,且第 3 节的核心论断已被实测推翻 —— 见下方更正横幅**

> # ⛔ 两处更正(2026-07-26,owner 指令,不得静默覆盖)
>
> ## 更正 1 —— 第 3 节关于队列库的论断是**错的**
>
> 本 ADR 第 3 节从**文档推断**得出「pooler transaction 模式破坏 pg-boss 与 Graphile Worker」。
> ADR-RM-006 用**实测**推翻了它:锁定版本 pg-boss 10.3.2、Graphile Worker 0.16.6、
> 自研 SKIP LOCKED **三者在 PgBouncer 1.24.1 transaction 模式下均能入队并消费**。
> 源码审计显示 pg-boss v10 只用 `pg_advisory_xact_lock`(**事务级**,pooler 安全)与轮询,
> 既不用 LISTEN/NOTIFY 也不用命名 PREPARE。
>
> transaction 模式真正的代价是别的:**LISTEN/NOTIFY 静默失效**、**会话级 advisory lock
> 静默失去互斥**、prepared statement 与临时表报错失败。第 3 节的表格按此理解重读。
>
> ⚠️ 但请注意:该实测用的是 **PgBouncer**,而 Supabase 用的是 **Supavisor**(另一套 Elixir 实现,
> 从未接触)。**PgBouncer 的实测不能替代 Supavisor 的实测** —— 这是 RM-3B 的硬门禁。
>
> ## 更正 2 —— 被评估项目的归属搞错了
>
> 本 ADR 评估的 `closdssdyuahxomxacju` 是 **OsbornModel 自己的 portal-v2 项目**,
> **不是 OSBORN PA 的**(PA 用的是 `pmdexudremfmsanuvnze`,完全另一个项目)。
> 因此**「跨产品边界」这一理由已被正式撤回**。
>
> **不复用该项目的决定维持不变,但依据更换为 workload / security / failure-domain 边界:**
> portal-v2 是在线用户与鉴权数据面,research-backend 是长任务、语料、报告与队列数据面;
> 两者负载、权限、备份、恢复与扩容周期都不同;research worker 不应消耗 portal 的连接预算;
> client-confidential 研究输入不应与 portal auth 数据默认共处;研究队列的故障、迁移或高负载
> 不应扩大到登录与门户可用性。**这是工作负载与故障域的隔离,不是产品边界。**
**上游约束:** ADR-RM-004 明确要求 **RM-3 必须先评估复用已付费的 Supabase Postgres,只有当延迟、连接池上限或治理隔离否决时才新开 TencentDB**。本 ADR 执行该评估。

---

## 1. 结论先行

**复用 Supabase 在网络与延迟上完全可行,但会在 RM-3 最核心的需求 —— 持久化队列 —— 上撞到一个结构性限制。** 因此本 ADR 给出的不是"复用/不复用"的二选一,而是**三个方案及其真实代价**,请 owner 裁决。

---

## 2. 实测证据(2026-07-26,全部现场取得)

### 2.1 延迟:不构成障碍 ✅

从腾讯云 Lighthouse(ap-singapore-3)到 Supabase:

| 测量 | 结果 |
|---|---|
| REST API 冷连接 | TLS 44ms / 总计 244ms |
| REST API 热连接 | 总计 **55–61ms** |
| Pooler TCP 建连(ap-southeast-1) | **8–10ms** |

Supabase 项目 `closdssdyuahxomxacju` 的 pooler 在 **ap-southeast-1**,与 Lighthouse **同区域**。延迟远优于原计划里"新加坡 → 未知区域"的担忧。

### 2.2 直连 Postgres:**不可能** ❌(这是最关键的发现)

```
db.closdssdyuahxomxacju.supabase.co
  AAAA  2406:da14:1772:ea00:645d:6d15:ec40:fe9c
  A     (无记录)
```

**Supabase 的直连 Postgres 端点是 IPv6-only。** 而实测 Lighthouse:

```
全局 IPv6 地址数: 0
IPv6 出网:      ❌ 不可用
```

→ **从这台 Lighthouse 直连 Supabase Postgres 在物理上不可能**,除非 (a) 给 Lighthouse 启用 IPv6,或 (b) 购买 Supabase 的 IPv4 附加服务(付费)。

> 这与 osborn-pa 的历史记录一致(当时也是"直连 db host 是 IPv6-only 本网不通",最终走 pooler)。

### 2.3 Pooler:可达 ✅ 但有模式代价

`aws-{0,1}-ap-southeast-1.pooler.supabase.com` 的 **5432(session 模式)与 6543(transaction 模式)从 Lighthouse 均可达**(有 IPv4)。

### 2.4 现状:portal-v2 **没有任何直连 Postgres 的用法**

生产环境变量里只有 `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`,**不存在 `DATABASE_URL` 或 `POSTGRES_URL`**。也就是说 portal-v2 全程走 REST/JS 客户端,**这个项目从未建立过直连 Postgres 的连接模式** —— 复用 Supabase 并不能"顺带沿用现成经验",那条路要从零铺。

---

## 3. 结构性冲突:pooler 模式 × 持久化队列

> **⛔ 本节结论已被 ADR-RM-006 的实测推翻,见文首更正 1。以下内容保留仅为决策留痕,
> 不得作为技术依据引用。**

RM-3 的核心交付是**持久化队列**(取代进程内存队列),要求 leases、heartbeat、有界重试、取消、死信、重启恢复。

主流 PostgreSQL 队列方案对连接模式有硬依赖:

| 方案 | 依赖 | transaction 模式(6543)下 |
|---|---|---|
| **pg-boss** | advisory locks、可选 LISTEN/NOTIFY | ❌ 会话级 advisory lock 失效 |
| **Graphile Worker** | LISTEN/NOTIFY、会话状态 | ❌ 明确不支持 |
| 自研 `FOR UPDATE SKIP LOCKED` 轮询 | 仅需事务 | ✅ 可用(但要自己实现 lease/心跳/死信) |

**transaction 模式会破坏 LISTEN/NOTIFY、会话级 advisory lock 与 prepared statement。**

**session 模式(5432)保留全部特性**,但连接数上限显著更低,且与 portal-v2 共享同一实例的连接预算 —— 而 portal-v2 是面向用户的关键路径,**队列 worker 抢占连接会直接伤害站点**。

> 这一点必须说清楚:ADR-RM-004 当时把"连接池上限"列为可能的否决项,现在证实**它确实是主要风险,而且风险落点不是性能而是站点可用性**。

---

## 4. 三个方案

### 方案 A:复用 Supabase(session 模式 pooler)

- ✅ 零新增账单、零新增供应商、同区域低延迟
- ✅ 队列库可自由选型(session 模式保留全部特性)
- ⚠️ **worker 连接与 portal-v2 共享预算,存在拖累站点的真实风险**
- ⚠️ 需给 worker 设死连接上限并压测,把风险量化后才能上生产
- ⚠️ 研究数据与产品数据同库,ADR-RM-002 的数据分级需重新审视

### 方案 B:新开 TencentDB PostgreSQL(原 RM-3 计划)

- ✅ 连接预算完全独立,**站点绝不会被队列拖累**
- ✅ 数据隔离干净,治理边界清晰
- ✅ Lighthouse 经 **CCN** 走内网直连(ADR-RM-004 已验证该能力存在)
- ❌ 新增账单(需现场询价,基础规格约 $15–30/月量级,**必须实测,不得沿用附录 —— 附录的 CBS 单价已被证实错 3–7 倍**)
- ❌ 新增供应商面与运维面(备份、补丁、监控)
- ❌ 需配置 CCN,增加一层网络复杂度

### 方案 C:先自研轻量队列留在 SQLite,把 PostgreSQL 推后

- ✅ 最快消除"进程内存队列"这一真实缺陷(重启即丢任务)
- ✅ 不引入任何新依赖,不动数据库落点
- ✅ 与 SQLite bridge 的 90 天期限并行推进,**把数据库迁移与队列持久化这两个变量解耦**
- ⚠️ SQLite 单写限制仍在,不支持横向 worker
- ⚠️ 只是把数据库决策推后,不是解决

---

## 5. 建议

> **⛔ 本节的方案 A(复用现有 Supabase)已被 owner 否决 —— 见文首更正 2。
> RM-3B 的首选目标改为「新建独立的 OsbornModel Research Supabase 项目」,
> TencentDB 保留为升级路径(需要独立 HA、明确 SLA、更长备份保留、私网或更高连接预算时)。
> 方案 C(先在 SQLite 上做持久化队列)已被采纳并正在实施(RM-3A)。**

**推荐方案 C 作为第一步,再在 A/B 之间裁决。**

理由:RM-3 目前把**两个独立问题**捆在了一起 ——「队列不持久」与「数据库该放哪」。前者是当前唯一会真实伤害用户的缺陷(容器重启会 `failInterrupted()` 硬失败运行中任务);后者是架构选型,可以从容评估。

先用 `FOR UPDATE SKIP LOCKED` 语义在现有 SQLite 上做出持久化队列(带 lease、心跳、有界重试、死信),**立刻消除重启丢任务**;同时把 A/B 的裁决建立在实测之上:

1. 向 owner 取得 Supabase 当前实例规格与连接上限(控制台可见)
2. 实测 TencentDB PostgreSQL 在 ap-singapore 的真实报价(**不沿用任何文档数值**)
3. 压测 worker 连接对 portal-v2 的影响

**若最终选 A**,必须用 **session 模式(5432)**,并给 worker 设硬连接上限。
**若最终选 B**,CCN 打通是前置工作。
**无论选哪个**,FTS5 trigram → PostgreSQL 的对等改写工作量相同(基线 `corpus-parity.json`,17 条查询,sha `dad571e4…`),那才是 RM-3 真正的技术难点 —— **不是数据量(全部数据仍不足 10MB)**。

---

## 6. 待 owner 裁决

- [ ] 采纳方案 C 先行(持久化队列留在 SQLite),还是直接在 A/B 中二选一?
- [ ] 若走 A:是否接受 worker 与 portal-v2 共享连接预算,并授权压测?
- [ ] 若走 B:是否接受新增账单与 CCN 配置?**需先实测报价**。
- [ ] 是否需要为 Lighthouse 启用 IPv6(可解锁 Supabase 直连,绕开 pooler 模式限制)—— 这是一条本 ADR 未展开的第四条路,值得单独评估。

---

## 附:本 ADR 未做的事

- 未实测 TencentDB 报价(需 owner 决定是否值得花时间)
- 未压测 pooler 连接争用(需 owner 授权对生产 Supabase 施压)
- 未评估「Lighthouse 启用 IPv6」的可行性与成本
- 未开始 FTS5 → PostgreSQL 的对等改写(所有方案共有,不影响本裁决)
