# RE-Fund-AI 后端运维手册（ops/）

生产链路：浏览器 → Vercel（osbornmodel.com，项目 `osborn-model`）→ `RESEARCH_BACKEND_URL`
（cloudflared quick tunnel）→ Mac 本机 `research-backend` :8990（SQLite + tsx）。

## launchd 常驻服务（3 个）

| Label | 脚本 | 触发 | 职责 |
|---|---|---|---|
| `com.refundai.backend` | `backend.sh` | RunAtLoad + KeepAlive | 起后端；**钉死 node@22**；启动前 ABI 自愈 |
| `com.refundai.tunnel`  | `tunnel-sync.sh` | RunAtLoad + KeepAlive | 仅跑 cloudflared quick tunnel + 写日志 |
| `com.refundai.health`  | `health.sh` | RunAtLoad + StartInterval 60s | 探活自愈 + URL 轮换独占式回写 Vercel |

日志：`/tmp/refundai-{backend,tunnel,health}.log`；URL 状态：`~/.refundai-tunnel-url`。

## 加固要点（2026-07-25）

1. **Node 版本钉死**：`backend.sh` 用 `/opt/homebrew/opt/node@22/bin/node`（keg-only 固定路径，
   ABI 127），不受 `brew upgrade node`（滚动到 v26/ABI 147）影响。根因即滚动 node 升级令
   `better-sqlite3`（按 ABI 127 编译）`ERR_DLOPEN_FAILED`，崩溃循环。`research-backend/.node-version`
   =22、`package.json engines.node=">=22 <23"`。
2. **原生模块 ABI 自愈（非盲目）**：`backend.sh` 启动前 `require('better-sqlite3')` 探测；
   **仅在加载失败时**（装机/升级后）`npm rebuild better-sqlite3` 一次，正常启动零重建。
3. **健康看门狗**：`KeepAlive` 只抓「进程退出」；`health.sh` 每 60s 抓「伪存活/hang」：
   `/health` 不通 → `kickstart -k` 后端；隧道进程缺失 → `kickstart -k` 隧道。
4. **Vercel URL 漂移自愈**：quick tunnel 每次重启换 URL。`health.sh` 检测 `LIVE≠STATE` 才重推
   `RESEARCH_BACKEND_URL` 并重部署，**验证 Vercel 实际值==LIVE 后才写 STATE**（修掉旧
   tunnel-sync「推送失败仍写 STATE → 静默漂移」的根因）。单写者，杜绝双写竞争。

## 安装 / 更新

```bash
# 前提：brew install node@22
zsh ops/install.sh          # 幂等；备份旧副本 → RUN/backup-<ts>/，装 3 脚本 + 3 plist
```
> 注意：`install.sh` 会 reload 隧道 → **URL 会轮换**（health 60s 内自动回写 Vercel）。
> 仅想热更后端而不断隧道：`cp ops/*.sh "$RUN/" && launchctl kickstart -k gui/$(id -u)/com.refundai.backend`。

## 回滚

- **ops 脚本/服务**：`git checkout <prev-sha> -- ops/ && zsh ops/install.sh`；
  或直接用备份：`cp "$RUN"/backup-<ts>/*.sh "$RUN/" && launchctl kickstart -k gui/$(id -u)/com.refundai.backend`。
- **原生模块**（如需退回某 node）：`cd research-backend && /opt/homebrew/opt/node@<ver>/bin/npm rebuild better-sqlite3`。
- **Vercel 部署**：`cd portal-v2 && vercel rollback`（或 `vercel promote <上一个 Ready 部署 URL>`）。
- **停用看门狗**：`launchctl unload ~/Library/LaunchAgents/com.refundai.health.plist`。

## 待办：永久具名隧道（消除 URL 轮换）

quick tunnel 的 URL 轮换是固有脆弱点。永久解法＝Cloudflare **具名隧道 + 固定自定义域名**
（如 `backend.osbornmodel.com`），需：① `cloudflared tunnel login`（浏览器登录 Cloudflare 账号）；
② 域名 DNS 托管在 Cloudflare（当前 osbornmodel/osbornhub 均在阿里云 hichina DNS）。
切换后 `RESEARCH_BACKEND_URL` 固定，`tunnel-sync.sh` + `health.sh` 的 URL 回写逻辑整体退役。
