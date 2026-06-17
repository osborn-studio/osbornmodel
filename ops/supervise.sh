#!/bin/zsh
# RE-Fund-AI 后端常驻 supervisor（方案 A，跑在用户会话，免 launchd / 免 Full Disk Access）。
# 职责：保活 research-backend + cloudflared 隧道；隧道 URL 变化时自动回写 EdgeOne 并重部署。
# 崩溃自拉起；活到 Mac 重启。重启后用 `zsh ops/start.sh` 再拉起即可。
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH

REPO=/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI
BE="$REPO/research-backend"
TLOG=/tmp/refundai-tunnel.log
STATE="$HOME/.refundai-tunnel-url"
echo $$ > /tmp/refundai-supervise.pid

start_backend() {
  curl -sf localhost:8990/health >/dev/null 2>&1 && return
  ( cd "$BE" && set -a && . ./.env && set +a && exec npx tsx src/index.ts ) >/tmp/refundai-backend.log 2>&1 &
}

start_tunnel() {
  pgrep -f "cloudflared tunnel --url http://localhost:8990" >/dev/null 2>&1 && return
  : > "$TLOG"
  nohup cloudflared tunnel --url http://localhost:8990 >>"$TLOG" 2>&1 &
}

sync_url() {
  local u last
  u=$(grep -oE "https://[a-z0-9-]+\.trycloudflare\.com" "$TLOG" 2>/dev/null | tail -1)
  [ -z "$u" ] && return
  last=$(cat "$STATE" 2>/dev/null)
  [ "$u" = "$last" ] && return
  ( cd "$REPO/portal-v2" \
    && edgeone pages env set RESEARCH_BACKEND_URL "$u" \
    && edgeone pages deploy -n re-fund-ai -e production -a global ) >/tmp/refundai-sync.log 2>&1 \
    && echo "$u" > "$STATE"
}

while true; do
  start_backend
  start_tunnel
  sleep 8
  sync_url
  sleep 30
done
