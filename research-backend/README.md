# research-backend

OsbornModel 研究后端(diligence/research jobs、search、pitch、generic DCF)。

## 鉴权契约(fail-closed)

**除 `GET /health` 外的所有路由都要求 `Authorization: Bearer <BACKEND_API_KEY>`。**

| 路由 | 鉴权 |
|---|---|
| `GET /health` | 无(唯一公开端点,仅返回 `{ok:true}`) |
| `GET/POST /jobs`, `GET /jobs/:id`, `GET /jobs/:id/report` | Bearer |
| `POST /pitch` | Bearer |
| `POST /dcf`, `POST /dcf/recompute` | Bearer |
| `POST /search` | Bearer(2026-07-25 起,Task 0 路由锁定) |
| `POST /fresh-data` | Bearer(2026-07-25 起,Task 0 路由锁定) |

约定:

- 新增路由必须挂 `guard`(见 `src/routes.ts`),`tests/api.test.ts` 的
  「除 /health 外所有已注册路由缺 bearer 一律 401」合约测试会强制这一点——
  新路由不加守卫且不进该清单会在 review 中被拒。
- 不存在任何关闭鉴权的环境旗标(架构决策 Decision 4,2026-07-25):
  回滚一律走部署版本回退,不走 auth bypass。
- 唯一合法调用方是 Vercel portal 的 `proxyBackend`
  (`portal-v2/lib/backend-proxy.ts`,注入 `BACKEND_API_KEY`)。

## 运行

生产运行在 Tencent Cloud Singapore 的隔离容器中，稳定入口为
`https://research-api.osbornmodel.com`。Mac launchd 与 quick tunnel 已退役，不能作为日常
启动或回滚路径。本地开发使用 `npm run dev`；生产发布与回滚见
[`DEPLOY.md`](DEPLOY.md) 和
[`../docs/runbooks/rm3b-postgres-cutover.md`](../docs/runbooks/rm3b-postgres-cutover.md)。

## 任务队列(RM-3A,ADR-RM-005 方案 C)

队列是**持久化**的：任务与业务数据落在同一个事务数据库的 `job_queue` 表里。
生产使用独立的 OsbornModel Research PostgreSQL 项目；SQLite 适配器继续用于本地开发、
回滚快照与兼容性测试。
`POST /jobs` 返回的瞬间任务已经落盘,重启/断电/`kill -9` 都不会丢。
(RM-3A 之前是进程内存态,并且每次启动都调 `failInterrupted()` 把所有
queued/running 任务写死成"服务重启,任务中断,请重新提交"——一次部署就报废
用户正在跑的研究。那条路径已被删除。)

- **交付语义:at-least-once + 幂等提交。** 任务体(网络/LLM 调用)可能被合法地
  执行一次以上:worker 被 `kill -9` 之后租约过期,任务会被重新投递,上一次已经
  发出去的副作用无法回滚。**不承诺 exactly-once。** 重跑是安全的:章节与报告
  都是 upsert,重跑只会覆盖出同样的行。
- **租约**:认领一个任务会授出 `JOB_LEASE_MS` 的租约,worker 每 1/4 租约期续租一次。
  优雅停机时租约立即交还(重启后马上被接手);`kill -9` 时租约自然过期后被回收。
  两种情况下任务都**回到可认领**,绝不被判失败。
- **有界重试**:失败按 `min(base * 2^(n-1), max)` 退避重投,退避写在 `next_run_at` 上;
  投递次数超过 `JOB_MAX_ATTEMPTS` 即进**死信**(终态,保留最后一次错误)。
- **写权 fencing**:业务写(章节/报告/状态)与"我是否仍持有本租约"在**同一个事务**里判定。
  租约已被接管的僵尸 worker 写不进任何东西(抛 `LeaseLostError` 并整笔回滚),
  盖不掉新 owner 的结果。AbortSignal 只是快路径,最后一道闸在数据库上。
- **入队原子性**:`POST /jobs` 把 jobs 行与 job_queue 行写在同一个事务里,
  失败则整笔回滚 —— 不会留下"既不可认领也到不了终态"的僵尸任务。
- **启动对账**:接住 RM-3A 之前留下的历史 queued/running 行,一律收编回队列。
  **对账永远不判失败**(重跑安全,静默判死用户任务不安全);单次收编有上限,
  超出的原样留到下次启动。
- 生产运维只使用独立 migrator/session 凭据执行只读检查；runtime 始终走 Supavisor
  transaction mode，代码禁止命名 prepared statement。不得把数据库 URL 作为命令参数或写入日志。

| 环境变量 | 默认 | 含义 |
|---|---|---|
| `JOB_CONCURRENCY` | 3 | 同时在跑的任务数 |
| `JOB_LEASE_MS` | 60000 | 单次租约时长(= `kill -9` 后的最坏恢复延迟) |
| `JOB_MAX_ATTEMPTS` | 3 | 投递次数上限,超过进死信 |
| `JOB_BACKOFF_BASE_MS` | 5000 | 退避基数 |
| `JOB_BACKOFF_MAX_MS` | 300000 | 退避上限 |
| `JOB_DRAIN_GRACE_MS` | 5000 | SIGTERM 排空时留给在途任务的宽限(必须 < 停机强杀 10s) |
| `JOB_MAX_LEASE_MS` | 900000 | 租约到期时间的绝对上限;超出即视为时钟异常留下的损坏值,按已过期回收 |
| `JOB_RECONCILE_MAX_ADOPT` | 1000 | 单次启动最多收编多少条孤儿任务(超出的原样留到下次) |
