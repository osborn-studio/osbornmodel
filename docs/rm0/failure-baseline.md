# RM-0 Failure Baseline — /tmp/refundai-backend.log (2026-07-25)

Log file: `/tmp/refundai-backend.log` — 71,293,652 bytes, 1,113,204 lines, birth 2026-07-19 06:46, last write 2026-07-25 07:38:34. (Log lines carry **no timestamps** — bare console output; time anchors below come from file metadata and `ps lstart`.) Analyzed with grep/tail only.

## Headline numbers

| Metric | Count | Method |
|---|---|---|
| Successful daemon starts logged | **2** | `grep -c "research-backend :8990"` startup banner |
| Crash exits (ERR_DLOPEN_FAILED) | **48,400** | `grep -c "ERR_DLOPEN"` = `grep -c "^Node.js v26.5.0"` = `grep -c "was compiled against"` — all three signatures agree exactly |
| Any other error/crash signature | **0** | inverse grep over the whole log leaves only: 2 startup banners + 2 provider lines (below) |

48,400 crashes × 10 s launchd ThrottleInterval ≈ 134 h ≈ 5.6 days of continuous crash-looping — consistent with log birth Jul 19 06:46 → first successful boot the morning of Jul 25. (The trigger predates the log: Homebrew node symlink moved to 26.5.0 on **Jul 15 10:07**; /tmp log only survives since the Jul 19 boot.)

## The incident, verbatim (lines 1–23 of the log, repeated 48,400×)

```
Error: The module '/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend/node_modules/better-sqlite3/build/Release/better_sqlite3.node'
was compiled against a different Node.js version using
NODE_MODULE_VERSION 127. This version of Node.js requires
NODE_MODULE_VERSION 147. Please try re-compiling or re-installing
the module (for instance, using `npm rebuild` or `npm install`).
    ...
    at new Db (/Volumes/.../research-backend/src/db.ts:42:14)
    at <anonymous> (/Volumes/.../research-backend/src/index.ts:11:12) {
  code: 'ERR_DLOPEN_FAILED'
}

Node.js v26.5.0
```

ABI 127 = Node 22.x build of better-sqlite3; ABI 147 = Node 26.5.0. Root cause: `brew upgrade` swapped `/opt/homebrew/bin/node` (Jul 15) under a launchd service that hardcodes that path; native module no longer loadable; KeepAlive retried every ~10 s for days. **The public research features were down the entire window** (backend dead ⇒ portal proxy returned 502 「研究后端不可达」).

Recovery: the last crash block is immediately followed (log lines 1,113,178→end) by the first successful banner — i.e. the fix (better-sqlite3 reinstall/rebuild for ABI 147) landed the morning of 2026-07-25, minutes before this baseline. Two successful boots since:

```
research-backend :8990 · primary=openai-compat/deepseek-chat · verifier=openai-compat/qwen-plus · search=router · concurrency=3 · corpus=189
research-backend :8990 · primary=openai-compat/deepseek-chat · verifier=openai-compat/qwen-plus · search=router · concurrency=3 · corpus=194   ← current pid 13785, started 07:38:33
```

Verified today (without touching the daemon): `require('better-sqlite3')` under `/opt/homebrew/bin/node` v26.5.0 loads OK.

## Provider failure patterns (sample, sanitized)

Only two provider lines exist in the whole retained log (both between the two successful boots this morning):

```
[anysearch] 响应格式未匹配，可能已变更 markdown 结构
[router] 全链无结果 intent=general steps=brave-web>anysearch>duckduckgo>research-store
```

I.e. one live search where the anysearch scraper's markdown-shape assumption broke and the full fallback chain (brave-web → anysearch → duckduckgo → research-store) returned nothing. Too little post-recovery runtime to establish provider failure *rates*; pre-Jul-19 history is gone (/tmp cleared at boot).

## Observability gaps (baseline facts for RM planning)

- **No HTTP access logs exist** — the Hono app has no logger middleware; requests are invisible unless they crash.
- No log timestamps, no log rotation (single 71 MB file in /tmp, lost on reboot).
- No alerting: a 5.6-day total outage produced no signal other than the growing log file.
- Crash-loop cost: ~48k process spawns also meant ~48k×`failInterrupted()` no-ops and a 71 MB log of a single repeated stack trace.
