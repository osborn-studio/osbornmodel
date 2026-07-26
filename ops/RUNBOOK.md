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

## 看门狗：幂等性 & 速率限制

- **幂等**：一切健康且 `LIVE==STATE` → `health.sh` 零动作退出（exit 0，日志空）。`kickstart -k`
  对「正在重启的 job」重复调用安全。
- **速率限制**：
  - launchd `StartInterval 60`，且**不重叠**——上一轮（如 2 分钟的 `vercel deploy`）未结束时不并发拉起。
  - 恢复类 `kickstart` 最快每 60s 一次（本地、廉价、有界）；后端进程本身受 plist `ThrottleInterval 10` 约束。
  - Vercel 重推**仅在 URL 轮换（`LIVE≠STATE`）时**触发，平时零调用；且加 **300s 冷却**
    （`~/.refundai-reconcile-attempt`），持续失败时最多每 5 分钟重试一次，不会刷爆 Vercel 部署。

## 剩余风险（keep 快隧道方案下）

1. **URL 轮换窗口**：隧道重启/开机后换 URL，`/diligence` 等后端功能会短暂不可用，直到 health
   下一周期（≤60s）检测并重推 + Vercel 部署（~1–2 分钟）。窗口约 **1–3 分钟**，自愈，无需人工。
   —— 彻底消除需永久具名隧道（见下）。
2. **单机依赖**：后端跑在这台 Mac + 外置 SSD。Mac 关机/睡眠、SSD 未挂载 → 后端不可达，
   看门狗也随之停摆（launchd 用户态）。`backend.sh` 会等 SSD 挂载最多 ~2 分钟。
3. **Vercel CLI 令牌**：health 的重推依赖本机 `vercel` 已登录态；令牌失效 → 重推失败（日志留痕、
   下周期重试），但不影响已在线的后端直连。**不轮换任何凭据**。
4. **node@22 维护线**：Homebrew `node@22` 若被弃用/移除，`backend.sh` fail-closed（exit 78）。
   届时改钉下一 LTS 并 `npm rebuild better-sqlite3`（见回滚）。

## 待办：永久具名隧道（消除 URL 轮换）

quick tunnel 的 URL 轮换是固有脆弱点。永久解法＝Cloudflare **具名隧道 + 固定自定义域名**
（如 `backend.osbornmodel.com`），需：① `cloudflared tunnel login`（浏览器登录 Cloudflare 账号）；
② 域名 DNS 托管在 Cloudflare（当前 osbornmodel/osbornhub 均在阿里云 hichina DNS）。
切换后 `RESEARCH_BACKEND_URL` 固定，`tunnel-sync.sh` + `health.sh` 的 URL 回写逻辑整体退役。
