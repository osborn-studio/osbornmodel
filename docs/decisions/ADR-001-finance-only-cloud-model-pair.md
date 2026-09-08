# ADR-001: Isolate the Finance Lab research model pair

## Status

Accepted for candidate implementation; production research activation is held.

## Date

2026-09-06

## Context

The owner approved PR #67 and its production deployment, and authorized cloud model configuration experiments within a cumulative CNY 100 test limit. PR #67 is merged at `21a6fccddcedc156cc897a285961dcd93b8c0f68`; both `www.osbornmodel.com` and the apex domain serve deployment `dpl_4pybTLneYgA5VqVTL9sxHH3M6Vyi`. That release enables fifteen calculation capabilities, not the fourteen research candidates.

The existing cloud backend serves other applications. Replacing its global primary/verifier models to experiment with financial reports would change those applications too. Valid model credentials and valid JSON also do not establish financial correctness.

## Decision

- Keep the existing managed-cloud worker, queue, storage, legacy providers and application routes. No Mac process, local model proxy or tunnel is introduced.
- Add a separate optional `FINANCE_RESEARCH_MODEL_PAIR`. Absence disables this research path; an explicit invalid value fails configuration. The only accepted values are `qwen38-deepseek4` and `deepseek4-qwen38`, indicating primary then reviewer.
- Reuse the existing DeepSeek primary credential and Qwen verifier credential only when their provider type and exact official endpoints match. The pair order does not change credential ownership. Never print or commit credentials.
- Fix the financial transport to `qwen3.8-max-0902` at the existing official DashScope endpoint and `deepseek-v4-pro` at the official DeepSeek endpoint. Both are separate provider instances. Production selection remains unset pending acceptance.
- Use bounded streaming JSON. Verify model identity throughout the received message, final usage, normal finish and the terminal SSE marker; cancel the reader on completion/failure. Do not accumulate or persist reasoning text. Redirects and automatic transport retries are disallowed.
- Bound each transport to 180 seconds and each three-stage engine run to 540 seconds, or the caller's shorter deadline. The observed Qwen synthesis alone took about 109 seconds; one 180-second budget for all three stages was too restrictive. This does not change the existing durable queue's at-least-once semantics or claim exactly-once billing.
- Preserve strict source, comparison and citation validation. Measurement basis must not mix accounting scope with analyst-consensus roles, source labels or publication timing. No fuzzy comparison, invented values, automatic JSON repair or acceptance-threshold relaxation is introduced.

## Alternatives and consequences

Changing the global providers was rejected because it changes unrelated applications. A desktop bridge was rejected because a user's computer must not serve production traffic. Treating a completed request as an accepted report was rejected: the Qwen transport succeeded while the report failed citation checks and independent semantic review. DeepSeek extraction succeeded, but its following synthesis hit the per-call deadline. Neither pair is therefore approved for general use on the strength of these probes.

The nine packaged pure reader/engine files must stay byte-identical to the backend source. The initial, never-applied migration `0028` may be repinned before release; production read-only inspection found zero research version rows. Migrations `0001–0027` remain byte-for-byte unchanged. After first release, incompatible changes require a new version/reader, not a rewrite of history.

## Acceptance before activation

1. Complete fixed baseline, changed-input and relevant conflict cases for each of the fourteen methods. Keep original failed responses and receipts; no selective replacement of fixtures.
2. Independently review arithmetic meaning, evidence coverage, contrary evidence and falsifiers. A structurally accepted response is not a semantic pass, and source-supplied data is not verified live market data.
3. Finish same-candidate cloud worker and authenticated browser tests, including owner isolation, history/replay, exports, feedback and cancellation. Account for queue redelivery when testing cost limits.
4. Obtain approval for the new PR head before merging/deploying it. PR #67 approval is not approval for subsequent research code or activation. Apply `0028`, explicit model configuration and member grants only against the verified release, keeping `sdp1995` excluded.

## Evidence and source references

Local evidence is under `osstack-evidence/finance14-cloud-20260906/`: production receipt, fixed fixtures, immutable cloud result bundles, shared budget ledger snapshots and candidate gates. The CNY 100 ledger conservatively reserves the full model context and capped output at peak/no-cache prices before each test call. Unknown usage keeps its full allocation permanently; those allocations are not measured spend.

- [DeepSeek thinking and mode controls](https://api-docs.deepseek.com/guides/thinking_mode/)
- [DeepSeek current CNY pricing](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)
- [Qwen thinking and streaming controls](https://help.aliyun.com/zh/model-studio/deep-thinking)
- [Qwen API output-token tolerance](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions)

The legacy canary CLI is diagnostic and does not by itself supply the shared CNY 100 ledger. Never use an unmetered bulk canary to claim compliance with this test authorization.
