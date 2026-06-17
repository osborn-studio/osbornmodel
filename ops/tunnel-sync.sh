#!/bin/zsh
# RE-Fund-AI cloudflared 隧道 + 自动回写 EdgeOne（managed by launchd com.refundai.tunnel）。
# 起一条 quick tunnel → 解析公网 URL → 若与上次不同则写入 EdgeOne env 并重部署 portal。
# cloudflared 在前台运行；它退出则本脚本退出，launchd 自动重启（新 URL → 再次同步）。
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH

REPO=/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI
LOG=/tmp/refundai-tunnel.log
STATE="$HOME/.refundai-tunnel-url"

until [ -d "$REPO/portal-v2" ]; do sleep 5; done
: > "$LOG"

# 后台：等 URL 出现，变化则同步到 EdgeOne
(
  url=""
  for i in $(seq 1 90); do
    u=$(grep -oE "https://[a-z0-9-]+\.trycloudflare\.com" "$LOG" 2>/dev/null | head -1)
    [ -n "$u" ] && { url="$u"; break; }
    sleep 2
  done
  [ -z "$url" ] && exit 0
  last=$(cat "$STATE" 2>/dev/null)
  if [ "$url" != "$last" ]; then
    cd "$REPO/portal-v2" || exit 0
    edgeone pages env set RESEARCH_BACKEND_URL "$url" >/tmp/refundai-sync.log 2>&1
    edgeone pages deploy -n re-fund-ai -e production -a global >>/tmp/refundai-sync.log 2>&1
    echo "$url" > "$STATE"
  fi
) &

exec cloudflared tunnel --url http://localhost:8990 >> "$LOG" 2>&1
