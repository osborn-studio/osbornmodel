#!/bin/zsh
# RE-Fund-AI cloudflared quick tunnel 运行器（launchd com.refundai.tunnel）。
# 仅负责起隧道并写日志：Vercel RESEARCH_BACKEND_URL 的回写/校验由 com.refundai.health 独占，
# 避免「隧道启动一次性同步」失败即静默漂移的老坑（2026-07-25 事故根因之一）。
# 隧道退出 → 本脚本退出 → launchd 重启（得到新 URL）→ health 周期检测轮换并重推 Vercel。
#
# 注：quick tunnel 每次重启都换 URL，是本架构的固有脆弱点。永久解法是「具名隧道 + 固定自定义域名」，
# 需 Cloudflare 账号登录 + 域名托管在 Cloudflare（当前 osbornmodel/osbornhub 均在阿里云 DNS）。
# 待用户裁决后切换；切换后本文件与 health.sh 的 URL 回写逻辑可整体退役。
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH

REPO=/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI
LOG=/tmp/refundai-tunnel.log

until [ -d "$REPO/portal-v2" ]; do sleep 5; done
: > "$LOG"

exec cloudflared tunnel --url http://localhost:8990 >> "$LOG" 2>&1
