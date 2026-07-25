#!/bin/zsh
# RE-Fund-AI research-backend launcher（launchd com.refundai.backend）。
# 关键：launchd 子进程读外置 SSD 需要 Full Disk Access。/bin/zsh 是系统保护二进制无法加入 FDA，
# 故这里 zsh 不读 SSD 内容，直接 exec 已授予 FDA 的 node，由 node 用 --env-file 读取 .env 与源码。
#
# RM-1：node 运行时钉死到 Homebrew node@22（keg-only，路径稳定，brew upgrade 不换大版本）。
# 绝不回退到 /opt/homebrew/bin/node —— 那是可变符号链接，2026-07 被 brew 升到 v26（ABI 147）后
# better-sqlite3（按 ABI 127 编译）ERR_DLOPEN_FAILED，launchd 崩溃循环 ~5.6 天 / 48,400 次退出。
# 钉死的 node 缺失 → exit 78（EX_CONFIG），fail-closed。
# 部署副本位于 "$HOME/Library/Application Support/refundai/backend.sh"，由 ops/install.sh 同步；
# 修改本文件后必须重新同步部署副本。
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH

NODE=/opt/homebrew/opt/node@22/bin/node
BE=/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend

if [ ! -x "$NODE" ]; then
  echo "[backend.sh] FATAL pinned node missing: $NODE (install: brew install node@22) — refusing to fall back to mutable /opt/homebrew/bin/node (exit 78)" >&2
  exit 78
fi

# 等外置 SSD 挂载（最多 ~2 分钟）；[ -e ] 只 stat 不读内容
for i in $(seq 1 24); do [ -e "$BE/src/index.ts" ] && break; sleep 5; done

# 切到后端目录，使 node 能从 $BE/node_modules 解析 tsx（launchd 默认 cwd 为 /）
cd "$BE" || exit 1

# node 已在「完全磁盘访问」中授权 → 由钉死的 node 读取 SSD 上的 .env 与 TS 源码
exec "$NODE" --env-file=.env --import tsx src/index.ts
