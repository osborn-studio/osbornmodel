# 后端常驻（方案 A：Mac + launchd，零成本）

研究后端是常驻 Node 服务（跑 8-12 分钟的研究任务 + SQLite），EdgeOne Pages（边缘函数）托管不了它，故留在本机。本目录用 launchd 让它**开机自启、崩溃自拉起、隧道地址变了自动回写 EdgeOne 并重部署**——只要 Mac 开机联网，公网门户的研究功能就一直可用，无需手动维护。

## 一次性前置（已完成）
launchd 子进程读外置 SSD 需要 **Full Disk Access**。`/bin/zsh` 是系统保护二进制无法加入 FDA，
故方案为：launchd→zsh 不读 SSD 内容，直接 `exec node`（已在「系统设置→隐私→完全磁盘访问」授权 `node`），
由 node 用 `--env-file` 读取 `.env` 与源码。**`node` 的 FDA 已授予，无需再碰系统设置。**
> 注意：给 app 改 FDA 后，运行中的宿主 app（如 Claude 桌面端）需重启才生效；曾因此短暂丢过 SSD 访问。

## 组成
- `backend.sh` — `cd` 后端目录并 `exec node --env-file=.env --import tsx src/index.ts`（node 直跑，带 FDA）。
- `supervise.sh` — 备用：在用户会话里保活（无需 launchd/FDA），重启后手动 `zsh ops/supervise.sh &` 即可。
- `tunnel-sync.sh` — 起 cloudflared quick tunnel；URL 一旦变化（如重启/重连）自动 `edgeone pages env set RESEARCH_BACKEND_URL` 并 `edgeone pages deploy`。
- `com.refundai.backend.plist` / `com.refundai.tunnel.plist` — launchd 配置（RunAtLoad + KeepAlive）。
- `install.sh` — 复制 plist 到 `~/Library/LaunchAgents` 并加载（幂等）。

## 安装 / 重载
```bash
zsh ops/install.sh
```

## 运维
```bash
launchctl list | grep refundai          # 状态（PID / 上次退出码）
tail -f /tmp/refundai-backend.log        # 后端日志
tail -f /tmp/refundai-tunnel.log         # 隧道日志（含当前 URL）
cat /tmp/refundai-sync.log               # 最近一次回写 EdgeOne 的日志
cat ~/.refundai-tunnel-url               # 当前已同步到 EdgeOne 的隧道 URL
# 停止：
launchctl unload ~/Library/LaunchAgents/com.refundai.{backend,tunnel}.plist
```

## 已知限制
- **依赖 Mac 开机联网**：Mac 关机/睡眠则后端不可用（此为方案 A 的取舍；要彻底脱离 Mac 见方案 B：常驻小机）。
- 隧道为 cloudflared quick tunnel，URL 每次重启会变——已由 `tunnel-sync.sh` 自动回写 EdgeOne，故对用户透明（仅在切换的 ~2 分钟内研究功能短暂不可用）。
- 前置依赖：`edgeone` CLI 已登录（陈斌账号）、`cloudflared` 已安装、`research-backend/.env` 已配置真实 key。
