# OsbornModel · 生产部署与验证

## 权威生产拓扑

| 组件 | 位置 | 健康入口 |
|---|---|---|
| Portal | Vercel `osborn-model` | `https://osbornmodel.com/login` |
| Research API | Tencent Cloud Singapore | `https://research-api.osbornmodel.com/ready` |
| Portal 数据 | OsbornModel Portal Supabase | Supabase Dashboard / migration history |
| Research 数据 | Tencent 云主机持久卷 | SQLite，RM-3B 完成前为权威存储 |

EdgeOne、Mac mini launchd、cloudflared quick tunnel 和随机 `trycloudflare.com` URL
均是退役路径。不要把它们重新写入 Vercel 环境变量，也不要启用
`com.refundai.backend`、`com.refundai.tunnel` 或 `com.refundai.health`。

## Portal 发布

Portal 由 Vercel 与 GitHub 集成发布。合并前必须通过：

```bash
cd portal-v2
npm ci
npm run lint
npm test
npm run build
```

Vercel 生产环境至少需要：

- `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `RESEARCH_BACKEND_URL=https://research-api.osbornmodel.com`
- `BACKEND_API_KEY`
- `RUN_PERSISTENCE_ENABLED` / `RUN_HISTORY_ENABLED` / `RUN_REPLAY_ENABLED`

service-role 和 backend key 只能进入服务端环境，不得加 `NEXT_PUBLIC_` 前缀。

## Research API 发布

Research API 运行在 Tencent Cloud 主机的隔离容器中，端口 `8990` 只绑定回环/容器
网络，由独立 HTTPS 站点反向代理。数据和受限环境文件位于
`/var/lib/osbornmodel`，不得落到共享系统盘路径或镜像中。

发布前运行：

```bash
cd research-backend
npm ci
npm run build
npm test
docker build -t osbornmodel-research-backend .
```

主机侧按现有 Compose/runbook 更新镜像，保持 CPU/内存限制、只读容器契约、独立
备份和 `/ready` 健康检查。禁止在日志中输出 provider key、backend key 或数据库
凭据。

## 发布后验收

```bash
curl -fsS https://research-api.osbornmodel.com/ready
curl -I https://osbornmodel.com/
curl -i https://research-api.osbornmodel.com/jobs
```

期望：`/ready` 返回 `ready=true` 且 `bridgeExpired=false`；Portal 未登录跳转到
`/login`；Research `/jobs` 无 Bearer 返回 `401`。随后手动触发并确认：

- `rm2-availability.yml`：公网可用性与 incident 状态
- `rm2-synthetic-proof.yml`：无付费模型调用的深度业务检查与泄漏门禁

故障响应、当前状态和恢复步骤见
[`runbooks/research-backend-service-status.md`](runbooks/research-backend-service-status.md)。

## 回滚原则

- Portal：在 Vercel 将上一已验证 deployment 提升为 production。
- Research API：恢复上一镜像；数据库回滚必须使用已验证的在线备份/恢复流程。
- 不得把 Mac mini 或 quick tunnel 当作自动回滚目标；这样会重新引入已关闭的 C1 风险。
