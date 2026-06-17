#!/bin/zsh
# 安装/重载 RE-Fund-AI 后端常驻服务（launchd）。幂等，可反复执行。
# 启动脚本复制到内置盘（launchd 读不了外置 /Volumes SSD 上的脚本）；脚本内部仍 cd 到 SSD 项目。
set -e
OPS=/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/ops
RUN="$HOME/Library/Application Support/refundai"
LA="$HOME/Library/LaunchAgents"
mkdir -p "$RUN" "$LA"

cp "$OPS/backend.sh" "$OPS/tunnel-sync.sh" "$RUN/"
chmod +x "$RUN/backend.sh" "$RUN/tunnel-sync.sh"

for label in com.refundai.backend com.refundai.tunnel; do
  cp "$OPS/$label.plist" "$LA/$label.plist"
  launchctl unload "$LA/$label.plist" 2>/dev/null || true
  launchctl load "$LA/$label.plist"
  echo "loaded $label"
done
echo "done. 状态: launchctl list | grep refundai"
echo "脚本运行副本: $RUN  | 日志: /tmp/refundai-*.log"
