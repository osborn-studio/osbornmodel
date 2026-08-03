# OsbornModel · 投资研究与承销测算平台

OsbornModel 是登录保护的投资研究和房地产承销平台。用户可以运行五个版本化
财务模型、保存与重放不可变运行记录，并发起联网研究、DCF、尽调和报告任务。

## 生产架构

| 层 | 权威生产位置 |
|---|---|
| Portal | Vercel 项目 `osborn-model`：<https://osbornmodel.com> |
| 身份与模型运行历史 | OsbornModel Portal Supabase 项目 |
| Research API | Tencent Cloud Singapore：<https://research-api.osbornmodel.com> |
| Research 状态 | 独立 Supabase `OsbornModel Research` 项目的 PostgreSQL；runtime 经 Supavisor transaction mode 访问 |
| 可用性与深度验证 | GitHub Actions：`rm2-availability.yml`、`rm2-synthetic-proof.yml` |

Mac mini 上的旧 backend、tunnel 和 health launch service 已停用并持久禁用，
不在生产流量路径中。EdgeOne 和 quick tunnel 只出现在历史材料中，不得用于新部署。

## 仓库结构

| 路径 | 说明 |
|---|---|
| `portal-v2/` | 当前 Next.js 16 Portal 与五模型计算引擎 |
| `research-backend/` | Hono 长任务、研究、搜索和持久队列服务 |
| `portal/` | 已被 `portal-v2` 取代的历史 v1 |
| `docs/` | 架构决策、运行手册、验证和关账证据 |

仓库的 GitHub slug 仍是 `re-fund-ai`，仅作为已有集成的技术标识；产品名称、
用户界面、包名和运维文档统一使用 **OsbornModel**。若重命名仓库，必须另行验证
Vercel、GitHub Actions、Supabase 回调、云主机拉取路径和外部链接。

## 本地验证

使用仓库锁定的 Node `22.23.1`：

```bash
cd portal-v2
npm ci
npm run lint
npm run build
npm test

cd ../research-backend
npm ci
npm run build
npm test
```

环境变量从各子项目的 `.env.example` 建立；真实密钥只放在本地密钥文件、Vercel
或云主机的受限 secret 文件中，不得提交到 Git 或写进日志。

## 运维入口

- 部署说明：[`docs/DEPLOY.md`](docs/DEPLOY.md)
- 服务状态与响应：[`docs/runbooks/research-backend-service-status.md`](docs/runbooks/research-backend-service-status.md)
- Mac 独立性关账：[`docs/evidence/rm2/2026-08-02-mac-independence-closeout.md`](docs/evidence/rm2/2026-08-02-mac-independence-closeout.md)
- 关账执行台账：[`docs/evidence/rm2/EXECUTION_LEDGER.md`](docs/evidence/rm2/EXECUTION_LEDGER.md)
