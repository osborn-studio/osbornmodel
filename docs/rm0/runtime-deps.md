# RM-0 Runtime Dependencies (2026-07-25)

## Live process (inspected, not touched)

- launchd service: `com.refundai.backend`, state `running`, pid 13785, started **2026-07-25 07:38:33** (uptime minutes at inspection — the daemon was restarted this morning, see failure-baseline.md).
- Process command line (`ps`): `/opt/homebrew/bin/node --env-file=.env --import tsx src/index.ts` (plus an esbuild 0.28.1 service child from tsx).
- Actual binary (`lsof`): `/opt/homebrew/Cellar/node/26.5.0/bin/node` → **Node v26.5.0, ABI (NODE_MODULE_VERSION) 147**.
- launchd invokes `/bin/zsh /Users/osborn/Library/Application Support/refundai/backend.sh` (zsh has no FDA; it `exec`s node, which holds the Full Disk Access grant needed to read the external SSD).

## The mutable `/opt/homebrew/bin/node` dependency (key fragility)

- `backend.sh` hardcodes `exec /opt/homebrew/bin/node …` — a **symlink into Homebrew's Cellar** (`ls -la`: `/opt/homebrew/bin/node -> ../Cellar/node/26.5.0/bin/node`, symlink mtime **Jul 15 10:07**).
- Any `brew upgrade node` atomically swaps the ABI under the daemon. This is exactly what caused the Jul 15→25 incident: node moved to v26.5.0 (ABI 147) while `better-sqlite3`'s native module was built for ABI 127 (Node 22) → `ERR_DLOPEN_FAILED` crash loop under launchd KeepAlive (evidence in failure-baseline.md).
- `node@22` (22.22.1_1) is still installed in Cellar but not linked.
- FDA is granted to "node" — a node upgrade may also invalidate the FDA grant identity (ops/README warns about FDA host-app restarts).

## better-sqlite3

- `package.json`: `"better-sqlite3": "^12.0.0"`; lockfile resolves **12.10.0** (`@types/better-sqlite3` 7.6.13).
- Native module: `node_modules/better-sqlite3/build/Release/better_sqlite3.node` (1,932,576 bytes, file mtime May 12 — timestamp preserved from the prebuilt archive).
- Verified today: the module **loads cleanly under the current node v26.5.0 / ABI 147** (`require('better-sqlite3')` → OK), consistent with a re-install/rebuild having ended the crash loop this morning.

## launchd plists (both backed up to the RM-0 backup dir)

- `~/Library/LaunchAgents/com.refundai.backend.plist` — RunAtLoad + KeepAlive, ThrottleInterval **10 s**, stdout+stderr → `/tmp/refundai-backend.log`. Runs `backend.sh`.
- `~/Library/LaunchAgents/com.refundai.tunnel.plist` — RunAtLoad + KeepAlive, ThrottleInterval 15 s, logs → `/tmp/refundai-tunnel-launchd.log`. Runs `tunnel-sync.sh` (the live copy at `~/Library/Application Support/refundai/`; repo copies in `ops/`).

## ops/ scripts (repo copies at `/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/ops/`)

| File | Role |
|---|---|
| `backend.sh` | waits up to ~2 min for SSD mount, `cd` backend dir, `exec /opt/homebrew/bin/node --env-file=.env --import tsx src/index.ts` |
| `tunnel-sync.sh` | runs `cloudflared tunnel --url http://localhost:8990` (quick tunnel); watches `/tmp/refundai-tunnel.log` for the `*.trycloudflare.com` URL; on change: `vercel env rm/add RESEARCH_BACKEND_URL production` + `vercel deploy --prod` (state file `~/.refundai-tunnel-url`, sync log `/tmp/refundai-sync.log`) |
| `supervise.sh` | non-launchd fallback keeper |
| `install.sh` | copies plists to `~/Library/LaunchAgents` and loads them |
| `com.refundai.{backend,tunnel}.plist` | source-of-truth copies of the live plists |

Note: the live scripts under `~/Library/Application Support/refundai/` are copies of `ops/*`; drift between the two is possible (live `backend.sh` matched `ops/backend.sh` content at inspection).

## Runtime chain summary (single-machine SPOFs)

SSD mount (`/Volumes/AIMATE_WORK`) → FDA-granted mutable Homebrew node → tsx/esbuild TS-on-the-fly (no build step) → better-sqlite3 native ABI match → launchd KeepAlive → cloudflared quick tunnel (URL rotates on every tunnel restart) → Vercel env rewrite + full production redeploy per rotation.

Env keys consumed (names only; values live in `research-backend/.env`, mode 0644 — never copied into backup): `PORT`, `BACKEND_API_KEY`, `DB_PATH`, `JOB_TIMEOUT_MS`, `JOB_CONCURRENCY`, `PRIMARY_PROVIDER/API_KEY/MODEL/BASE_URL`, `VERIFIER_PROVIDER/API_KEY/MODEL/BASE_URL`, `SEARCH_PROVIDER`, `SEARCH_API_KEY`, `BRAVE_SEARCH_API_KEY`, `BRAVE_ANSWER_API_KEY`, `ANYSEARCH_API_KEY`. Non-secret values: PORT=8990, DB_PATH=./data/research.db, JOB_TIMEOUT_MS=1800000, JOB_CONCURRENCY=3, PRIMARY=openai-compat/deepseek-chat, VERIFIER=openai-compat/qwen-plus, SEARCH_PROVIDER=router. A `.env.bak-20260712-191327` sibling backup file also exists next to `.env`.
