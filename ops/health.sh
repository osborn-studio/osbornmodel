#!/bin/zsh
# RE-Fund-AI 健康看门狗（launchd com.refundai.health，StartInterval 60s）。
# 为什么需要它：launchd KeepAlive 只在进程「退出」时重启，抓不到
#   (a) 进程存活但 /health 不通（hang / 事件循环卡死）；
#   (b) ABI 不匹配导致的崩溃循环里「伪存活」窗口；
#   (c) quick tunnel URL 轮换后 Vercel RESEARCH_BACKEND_URL 静默漂移。
# 职责：
#   1) 后端 /health 探活 → 不健康则 kickstart com.refundai.backend
#   2) 隧道进程探活    → 不在则 kickstart com.refundai.tunnel
#   3) 隧道 URL 轮换   → 独占式重推 Vercel 并重部署，「验证通过后」才信任 STATE
# 安全：绝不打印、绝不轮换任何密钥；Vercel 值只读进临时文件比对后即删。
export PATH=/opt/homebrew/opt/node@22/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH

REPO=/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI
STATE="$HOME/.refundai-tunnel-url"
LOG=/tmp/refundai-health.log
UID_=$(id -u)
ts() { date '+%F %T'; }

# SSD 未挂载时不误判后端（探活会失败但重启也无意义）——直接静默退出等下一周期。
[ -d "$REPO/portal-v2" ] || exit 0

# 1) 后端探活
if ! curl -sf -m 8 http://localhost:8990/health >/dev/null 2>&1; then
  echo "[$(ts)] backend /health 不通 → kickstart com.refundai.backend" >> "$LOG"
  launchctl kickstart -k "gui/$UID_/com.refundai.backend" >>"$LOG" 2>&1
  exit 0   # 下一周期复验，避免与重启竞争
fi

# 2) 隧道探活
if ! pgrep -f "cloudflared tunnel --url http://localhost:8990" >/dev/null 2>&1; then
  echo "[$(ts)] cloudflared 隧道进程缺失 → kickstart com.refundai.tunnel" >> "$LOG"
  launchctl kickstart -k "gui/$UID_/com.refundai.tunnel" >>"$LOG" 2>&1
  exit 0
fi

# 3) URL 轮换核对（仅在 LIVE≠STATE 时动作，平时零打扰 Vercel）
LIVE=$(grep -oE "https://[a-z0-9-]+\.trycloudflare\.com" /tmp/refundai-tunnel.log 2>/dev/null | tail -1)
[ -z "$LIVE" ] && exit 0
LAST=$(cat "$STATE" 2>/dev/null)
[ "$LIVE" = "$LAST" ] && exit 0

# 速率限制：轮换后的 Vercel 重推最多每 300s 一次。防止「持续 deploy 失败」时每 60s 刷一次
# Vercel 部署（STATE 只在验证成功后才写 → 失败会重试，故必须给重试加冷却）。
COOL="$HOME/.refundai-reconcile-attempt"
if [ -f "$COOL" ]; then
  AGE=$(( $(date +%s) - $(stat -f %m "$COOL" 2>/dev/null || echo 0) ))
  if [ "$AGE" -lt 300 ]; then
    echo "[$(ts)] URL 轮换但距上次重推 ${AGE}s(<300s)→ 冷却中跳过" >> "$LOG"
    exit 0
  fi
fi
: > "$COOL"   # 记录本次尝试时刻（无论成败）

echo "[$(ts)] tunnel URL 轮换：${LAST:-<none>} -> $LIVE → 重推 Vercel" >> "$LOG"
cd "$REPO/portal-v2" || exit 0
vercel env rm RESEARCH_BACKEND_URL production --yes >>"$LOG" 2>&1
printf '%s' "$LIVE" | vercel env add RESEARCH_BACKEND_URL production >>"$LOG" 2>&1
if vercel deploy --prod --yes >>"$LOG" 2>&1; then
  # 根因修复：旧 tunnel-sync 推送失败仍写 STATE → 静默漂移。此处「验证通过后」才写 STATE。
  TMP=$(mktemp)
  if vercel env pull "$TMP" --environment=production --yes >/dev/null 2>&1; then
    VVAL=$(grep -E "^RESEARCH_BACKEND_URL=" "$TMP" | cut -d= -f2-)
    VVAL=${VVAL//\"/}; VVAL=${VVAL//\'/}
    if [ "$VVAL" = "$LIVE" ]; then
      echo "$LIVE" > "$STATE"
      echo "[$(ts)] reconcile 已验证，STATE 更新" >> "$LOG"
    else
      echo "[$(ts)] deploy 完成但校验不符（$VVAL）→ 不写 STATE，下周期重试" >> "$LOG"
    fi
  fi
  rm -f "$TMP"
else
  echo "[$(ts)] vercel deploy 失败 → 不写 STATE，下周期重试" >> "$LOG"
fi
