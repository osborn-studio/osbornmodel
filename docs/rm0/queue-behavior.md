# RM-0 Queue & Restart Semantics (2026-07-25)

Evidence: `research-backend/src/queue.ts`, `src/index.ts`, `src/db.ts`, `src/pipeline/run.ts`. Baseline `f4398d02`.

## Queue implementation (`src/queue.ts`)

- **Pure in-memory FIFO** (`private q: string[]` of job ids). No persistence, no redelivery, no retry.
- `enqueue(jobId)` pushes and pumps; `pump()` starts runners while `active < concurrency`.
- Runner rejections are swallowed (`.catch(() => {})`) — error recording is the runner's job (`runJob` writes `status='failed'` to db); the queue only guarantees it keeps draining.
- Concurrency: constructor arg, min-clamped to 1.

## Concurrency config

- `JOB_CONCURRENCY` env → `config.jobConcurrency` (default 3, `Math.max(1, …)`); live .env sets `JOB_CONCURRENCY=3` and the startup banner confirms `concurrency=3`.
- `JOB_TIMEOUT_MS` env → default 1,800,000 (30 min); live .env sets 1800000. Timeout is enforced inside the pipeline (verify stage degrades to `low-confidence` past deadline), not by the queue.

## Restart semantics — exact behavior

On process start (`src/index.ts`):
```ts
const db = new Db(config.dbPath);
db.failInterrupted(); // 重启恢复：中断任务判失败
```
`Db.failInterrupted()` (`src/db.ts`):
```sql
UPDATE jobs SET status='failed', error='服务重启，任务中断，请重新提交', updated_at=<now>
WHERE status IN ('queued','running');
```

Consequences:
1. **Any job queued or running at crash/restart is permanently failed** — never resumed, never re-enqueued. The user-facing contract is "please resubmit" (the error string literally says so).
2. Because the queue is memory-only, a restart with jobs mid-flight loses queue order entirely; `failInterrupted` is the only reconciliation.
3. Partial work survives as rows: `sections` written before the crash remain (orphaned under a failed job); no report row is written unless the job reached the report stage.
4. During the Jul 19–25 crash loop (see failure-baseline.md) this ran on every one of the ~48k boot attempts — a no-op after the first, since no jobs could be created while the process was down.

## Job state machine (`src/db.ts` `JobStatus` + `src/pipeline/run.ts`)

`status ∈ queued | running | done | failed`; `stage ∈ null | plan | research | verify | report`.

Transitions in `runJob`:
1. create → `queued` / stage null / progress 0 (routes.ts `POST /jobs` + enqueue)
2. runner start → `running` / `stage='plan'`
3. → `stage='research'`; progress incremented per drafted section (`progress = drafts.length`)
4. → `stage='verify'`; per-section `verify_status ∈ verified?|missing|low-confidence` (degraded draft → `missing`; past deadline → `low-confidence` "任务超时"; verifier call failure → `low-confidence`)
5. → `stage='report'`; report HTML saved (upsert into `reports`)
6. success → `status='done'`, `stage='report'`, `progress=plans.length`
7. any throw → `status='failed'`, `error=<message>` (stage left at wherever it died)
8. restart while in 1–5 → `status='failed'`, `error='服务重启，任务中断，请重新提交'`

Portal visibility: `GET /jobs/:id` exposes status/stage/progress/error; report endpoint returns 409 until `done`.

## RM implications

- Restarting the backend is **lossy for in-flight jobs by design** (accepted UX: resubmit). Any RM-phase restart must be scheduled when `SELECT COUNT(*) FROM jobs WHERE status IN ('queued','running')` is 0 (it was 0 at this snapshot).
- No idempotency keys, no dedup: resubmission creates a new job id.
- launchd `KeepAlive` + `ThrottleInterval 10` restarts the process automatically on crash — combined with `failInterrupted`, a crash loop silently fails every job submitted in between successful boots.
