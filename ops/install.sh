#!/bin/zsh
# 安装/重载 RE-Fund-AI 后端常驻服务（launchd）。幂等，可反复执行。
# 启动脚本复制到内置盘（launchd 读不了外置 /Volumes SSD 上的脚本）；脚本内部仍 cd 到 SSD 项目。
set -e
OPS=/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/ops
RUN="$HOME/Library/Application Support/refundai"
LA="$HOME/Library/LaunchAgents"
mkdir -p "$RUN" "$LA"

# 前置：钉死的 node@22 必须存在（backend.sh 拒绝回退到可变 node）。
NODE22=/opt/homebrew/opt/node@22/bin/node
if [ ! -x "$NODE22" ]; then
  echo "FATAL: 钉死运行时缺失 $NODE22 — 先执行: brew install node@22" >&2
  exit 1
fi
echo "pinned node: $($NODE22 -v) (ABI $($NODE22 -e 'process.stdout.write(process.versions.modules)'))"

# 备份当前已部署副本（回滚用）
if [ -d "$RUN" ]; then
  BK="$RUN/backup-$(date '+%Y%m%d-%H%M%S')"; mkdir -p "$BK"
  cp "$RUN"/*.sh "$BK/" 2>/dev/null || true
  echo "已备份旧运行副本 → $BK"
fi

cp "$OPS/backend.sh" "$OPS/tunnel-sync.sh" "$OPS/health.sh" "$RUN/"
chmod +x "$RUN/backend.sh" "$RUN/tunnel-sync.sh" "$RUN/health.sh"

for label in com.refundai.backend com.refundai.tunnel com.refundai.health; do
  cp "$OPS/$label.plist" "$LA/$label.plist"
  launchctl unload "$LA/$label.plist" 2>/dev/null || true
  launchctl load "$LA/$label.plist"
  echo "loaded $label"
done
echo "done. 状态: launchctl list | grep refundai"
echo "脚本运行副本: $RUN  | 日志: /tmp/refundai-*.log（backend/tunnel/health）"
