#!/bin/zsh
# RE-Fund-AI cloudflared 隧道 + 自动回写 Vercel(主) 与 EdgeOne(回退期保留)（managed by launchd com.refundai.tunnel）。
# 起一条 quick tunnel → 解析公网 URL → 若与上次不同则同步两个平台的 RESEARCH_BACKEND_URL 并重部署。
# cloudflared 在前台运行；它退出则本脚本退出，launchd 自动重启（新 URL → 再次同步）。
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH

REPO=/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI
LOG=/tmp/refundai-tunnel.log
SYNC=/tmp/refundai-sync.log
STATE="$HOME/.refundai-tunnel-url"

until [ -d "$REPO/portal-v2" ]; do sleep 5; done
: > "$LOG"

# 后台：等 URL 出现，变化则同步到 Vercel + EdgeOne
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
    echo "[$(date '+%F %T')] tunnel URL changed: $last -> $url" >> "$SYNC"

    # ── Vercel（主站 osbornmodel.com，项目 osborn-model；portal-v2/.vercel 已 link）──
    vercel env rm RESEARCH_BACKEND_URL production --yes >> "$SYNC" 2>&1
    printf '%s' "$url" | vercel env add RESEARCH_BACKEND_URL production >> "$SYNC" 2>&1
    vercel deploy --prod --yes >> "$SYNC" 2>&1 \
      && echo "[$(date '+%F %T')] vercel synced" >> "$SYNC" \
      || echo "[$(date '+%F %T')] vercel sync FAILED" >> "$SYNC"

    # ── EdgeOne（旧址 re-fund-ai，回退期保留；下线后可删除此段）──
    edgeone pages env set RESEARCH_BACKEND_URL "$url" >> "$SYNC" 2>&1
    edgeone pages deploy -n re-fund-ai -e production -a global >> "$SYNC" 2>&1 \
      && echo "[$(date '+%F %T')] edgeone synced" >> "$SYNC" \
      || echo "[$(date '+%F %T')] edgeone sync FAILED" >> "$SYNC"

    echo "$url" > "$STATE"
  fi
) &

exec cloudflared tunnel --url http://localhost:8990 >> "$LOG" 2>&1
