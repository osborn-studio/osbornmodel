#!/bin/zsh
# RE-Fund-AI research-backend launcher（launchd com.refundai.backend）。
# 关键：launchd 子进程读外置 SSD 需要 Full Disk Access。/bin/zsh 是系统保护二进制无法加入 FDA，
# 故这里 zsh 不读 SSD 内容，直接 exec 已授予 FDA 的 node，由 node 用 --env-file 读取 .env 与源码。
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH

BE=/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend

# 等外置 SSD 挂载（最多 ~2 分钟）；[ -e ] 只 stat 不读内容
for i in $(seq 1 24); do [ -e "$BE/src/index.ts" ] && break; sleep 5; done

# 切到后端目录，使 node 能从 $BE/node_modules 解析 tsx（launchd 默认 cwd 为 /）
cd "$BE" || exit 1

# node 已在「完全磁盘访问」中授权 → 由 node 读取 SSD 上的 .env 与 TS 源码
exec /opt/homebrew/bin/node --env-file=.env --import tsx src/index.ts
