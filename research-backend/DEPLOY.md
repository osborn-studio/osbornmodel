# research-backend · 部署

## 形态
独立 Node 长任务服务。一期部署在可常驻的云主机（建议国内轻量服务器，2C2G 起）；
二期可整体搬迁公司内网/本地（SQLite 单文件 + 无外部依赖，搬迁 = 拷目录 + 配 env）。

## 环境变量
见 `.env.example`。生产必填：
- `BACKEND_API_KEY`：与 EdgeOne 侧一致的长随机串（`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`）
- `PRIMARY_*` / `VERIFIER_*` / `SEARCH_*`：按实际持有的 key 配置（见 .env.example 注释）

**生产 provider 守卫（fail-closed，`src/provider-guard.ts`）**：`NODE_ENV=production` 下
`PRIMARY_PROVIDER` / `VERIFIER_PROVIDER` **必须显式配置且不得为 `mock`**（不配会默认成 mock），
搜索也不得解析为 `mock` / `none`（即必须给 `BRAVE_SEARCH_API_KEY` 或显式搜索 provider + key）。
违反 → 一行 `[startup] FATAL config …`（点名出问题的变量）+ `exit 78`，进程根本走不到 `serve()`，
`/ready` 因此不可能在错配实例上返回 200。非生产（测试/本地）不受影响，mock 仍是默认。

## Docker 方式（推荐，RM-2 容器契约）
镜像为生产模式（`NODE_ENV=production`）：数据库路径经 `DATABASE_PATH` 供给，
且必须落在挂载数据根 `DATA_ROOT`（默认 `/var/lib/osbornmodel`）之内；
拒绝 `:memory:`、根外路径、相对路径与符号链接逃逸（fail-closed，exit 78）。
持久卷必须挂到 `/var/lib/osbornmodel`（单写者约束，ADR-RM-003）。
入口先跑 abi 门禁再起服务；SIGTERM 优雅停机（先停收新工作，超时强杀）；
HEALTHCHECK 打 `/ready`（含 `bridgeExpired` 字段，ADR-RM-003 桥到期监控断言点）。
```bash
docker build -t rf-research-backend .
docker run -d --name rf-research \
  --env-file .env \
  -v rf-research-data:/var/lib/osbornmodel \
  -p 127.0.0.1:8990:8990 \
  --memory=768m --memory-swap=768m --memory-reservation=256m \
  --restart unless-stopped \
  rf-research-backend
```
`--memory-swap` 必须等于 `--memory`（等值 = 容器禁用 swap）：Docker 默认 `MemorySwap=2×memory`，
失控容器会吃掉宿主共享 swap、在 OOM killer 动手之前先把同机 `work-monitor` 拖进 swap 抖动；
`--memory-reservation=256m` 是软下限（实测 HTTP 路径峰值 69.4MiB，真实任务并发 3 未测）。

## 裸机 pm2 方式
```bash
npm ci --omit=dev
pm2 start "npx tsx src/index.ts" --name rf-research
pm2 save
```

## HTTPS 反代（Caddy，自动证书）
```
research.yourdomain.com {
  reverse_proxy 127.0.0.1:8990
}
```

## 上线自检
1. `curl https://research.yourdomain.com/health` → `{"ok":true}`
2. 无 Bearer 调 `/jobs` → 401
3. 带 Bearer POST 一单 mock 不行（生产是真 provider）——用真实公司小冒烟：
   POST /jobs {"companyName":"<真实公司>"} → 数分钟后 done → /report 输出 7 段 A4 HTML
