# 已退役：Mac 本机生产后台

OsbornModel 的生产研究入口为 https://research-api.osbornmodel.com，运行在腾讯云，
任务、报告保存在云端 PostgreSQL。Vercel 负责门户与计算 API；纯浏览器应用在用户浏览器计算。
任何应用都不应依赖 Mac 上的 backend、tunnel 或 health 进程启动。

本目录保留历史配置用于追溯，不再安装或启动生产服务：

- `install.sh`、`supervise.sh`、`tunnel-sync.sh`：明确退出，不修改生产环境，不启动进程。
- `health.sh`：仅检查固定云端 /ready；不修复、不部署、不写 Vercel。
- 历史 `backend.sh` 与 plist：仅供追溯，禁止重新加载为生产服务。

部署前必须通过 `portal-v2/lib/backend-origin.ts`：生产及预览环境只允许固定 HTTPS origin，
禁止 localhost、局域网或临时隧道。后端代理禁止自动重定向。
故障时检查云端服务和日志，不恢复 Mac 隧道。

云端运维与本次验收记录见仓库 `docs/operations/2026-09-05-cloud-independent.md`。
