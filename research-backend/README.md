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

launchd `com.refundai.backend` → `ops/backend.sh` → `node --import tsx src/index.ts`(:8990)。
日志:`/tmp/refundai-backend.log`。重启:

```bash
launchctl kickstart -k gui/$(id -u)/com.refundai.backend
```

注意:队列是进程内存态(RM-3 前),重启会丢队列中/运行中的 job —— 重启前先查
`GET /jobs` 确认无 running。
