#!/usr/bin/env bash
# One-time deps and the portal production build (needs network: npm, chromium, and next/font/google at build time). Idempotent.
set -euo pipefail
source "$(dirname "$0")/env.sh"
for t in npm git curl python3 uv unshare; do command -v "$t" >/dev/null || { echo "missing tool: $t" >&2; exit 1; }; done
mkdir -p "$CACHE_DIR/nodepkg" "$LOG_DIR"
if [[ "$(node --version 2>/dev/null || true)" != "v$NODE_VERSION" ]]; then
  (cd "$CACHE_DIR/nodepkg" && { [[ -f package.json ]] || npm init -y >/dev/null; } && npm i --silent --no-audit --no-fund "node@$NODE_VERSION") >"$LOG_DIR/node-install.log" 2>&1 \
    || { echo "node install failed; see $LOG_DIR/node-install.log" >&2; exit 1; }
fi
[[ "$(node --version)" == "v$NODE_VERSION" ]] || { echo "node is not v$NODE_VERSION" >&2; exit 1; }
for d in portal-v2 research-backend; do
  [[ -d "$REPO_ROOT/$d/node_modules/.package-lock.json" || -f "$REPO_ROOT/$d/node_modules/.package-lock.json" ]] || \
    (cd "$REPO_ROOT/$d" && npm ci --no-audit --no-fund) >"$LOG_DIR/npm-ci-$d.log" 2>&1 || { echo "npm ci $d failed; see $LOG_DIR/npm-ci-$d.log" >&2; exit 1; }
done
if ! "$PY" -c 'import playwright' 2>/dev/null; then
  [[ -x "$PY" ]] || uv venv -q --python 3.12 "$VERIFY_TOOLS_VENV"
  VIRTUAL_ENV="$VERIFY_TOOLS_VENV" uv pip install -q playwright==1.55.0
fi
"$PY" -c 'import os,sys; from playwright.sync_api import sync_playwright
p=sync_playwright().start(); ok=os.path.exists(p.chromium.executable_path); p.stop(); sys.exit(0 if ok else 1)' 2>/dev/null \
  || "$VERIFY_TOOLS_VENV/bin/playwright" install chromium >"$LOG_DIR/playwright-py-install.log" 2>&1 \
  || { echo "playwright (python) install failed; see $LOG_DIR/playwright-py-install.log" >&2; exit 1; }
(cd "$REPO_ROOT/portal-v2" && npx playwright install chromium) >"$LOG_DIR/playwright-node-install.log" 2>&1 \
  || { echo "playwright (node) install failed; see $LOG_DIR/playwright-node-install.log" >&2; exit 1; }
# The repo's own `npm run build` (CI step). It needs the network for next/font/google, so it runs here, once per setup, and
# drive.py reports its result from $LOG_DIR/portal-build.rc. RESEARCH_BACKEND_URL stays unset: a production build refuses anything but the fixed cloud origin.
rc=0
(cd "$REPO_ROOT/portal-v2" && env -i PATH="$PATH" HOME="$HOME" NEXT_TELEMETRY_DISABLED=1 \
  NEXT_PUBLIC_SUPABASE_URL="$SYNTH_SUPABASE_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$SYNTH_SUPABASE_ANON" \
  SUPABASE_URL="$SYNTH_SUPABASE_URL" SUPABASE_ANON_KEY="$SYNTH_SUPABASE_ANON" BACKEND_API_KEY="$SYNTH_BACKEND_KEY" \
  npm run build) >"$LOG_DIR/portal-build.log" 2>&1 || rc=$?
echo "$rc" >"$LOG_DIR/portal-build.rc"
[[ "$rc" == 0 ]] || { echo "portal build failed (rc $rc); see $LOG_DIR/portal-build.log" >&2; exit 1; }
echo "deps ok: node $(node --version), npm $(npm --version), playwright(py) $("$PY" -c 'import importlib.metadata as m;print(m.version("playwright"))'), portal built"
