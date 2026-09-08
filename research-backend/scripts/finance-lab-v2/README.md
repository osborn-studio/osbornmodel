# Finance14 real-cloud synthetic canary

Prepared for an explicitly authorized invocation in the existing configured cloud container. **Not executed by implementation tests.** Uses `loadConfig` / `buildLlm`; no new accounts, shell tool calls, local service dependencies, HTTP jobs, database changes or deployment operations.

The output directory must have an existing parent and must not itself exist. Files are private, synthetic-only and never overwritten. The configured model names are recorded; credentials, raw provider errors and environment variables are not.

```sh
node --import tsx scripts/finance-lab-v2/canary.ts --out=/var/lib/osbornmodel/finance14-canary-unique --concurrency=2
```

Default: all fourteen skills × frozen baseline + meaningful perturbation = 28 runs, at most 84 provider calls / 672,000 requested output tokens. Each run has a 540-second deadline; the whole command has a 90-minute deadline. Concurrency defaults to one, maximum two. These are requested-answer caps, not billable-token or cost limits: thinking-enabled transports may add reasoning tokens. Existing legacy transports may consume their outstanding request budget after caller cancellation. This historical CLI does not enforce the owner's cumulative CNY100 authorization and must not be used as an unmetered replacement for the separately metered cloud experiment.

Use `--skills=equity.stock-analysis,research.earnings-commentary` for a small authorized canary. `--cases=all` adds unresolved-source-conflict cases: 42 runs maximum, 126 calls / 1,008,000 requested output tokens. `--cases=conflict` runs only negative fixtures. A requested perturbation always requires a baseline in the same invocation. `--max-runs=N`, `--timeout-ms=N` and `--total-timeout-ms=N` can lower budgets, never exceed the hard limits. No automatic retries.

Outputs:

- `plan.json`: exact frozen/perturbed synthetic packets, registered sample lineage, planned budgets and configured provider identities.
- Individual `*.result.json`: full retained source text, fact identities/quotes, arithmetic, analysis, missing evidence, primary/reviewer identity and content hashes. Conflict rejections have no accepted result.
- Individual `*.receipt.json`: execution and per-case checks. The final `summary.json` additionally contains paired perturbation checks and is authoritative for overall status.
- Individual `*.call-N.synthetic-response.json`: private raw model response plus the synthetic request, response/request hashes and configured model identity, retained before validation. Never use this harness for real user packets. Transport error bodies and credentials are never retained; `transportFailures` records only recognized HTTP status, timeout or an allowlisted network error category.
- `summary.json`: requested token and wall-time accounting, pure provenance/arithmetic checks, sensitivity and visible conflict outcomes. Exit nonzero on unexpected engine rejection, failed numerical golden, missing salient fact sensitivity or incomplete run set.

The paired receipt also records `extractionDrift`: structured facts from unchanged documents are compared without treating model-assigned IDs as meaningful. `LLM_NONDETERMINISM_OBSERVED` records added/removed facts; `NO_STRUCTURED_DRIFT_OBSERVED` is only an observation for those calls, not a stability guarantee. Neither is a semantic pass. Source hashes alone cannot establish stable extraction, correct reasoning or edit causality.

All receipts state `NEEDS_HUMAN_REVIEW` for semantic verdict. The harness does not claim source-hash changes, fact counts, headings, keywords, model self-grades or a polished report prove substantive financial analysis. Human/Fable review should read the full results against each skill's `methods.ts` rubric and the source-specific perturbation in the plan. Technical checks can fail on extraction/normalization differences; inspect them rather than weakening goldens after seeing outputs. Hosted browser, durable-job, retention, cross-owner, Mac-disconnected operation and release approval remain separate gates.

Accepted engine results also retain the three original response strings and hashes in `modelTrace`. The adapter only resolves registered exact source spans and removes one complete outer JSON code fence, with a visible warning. It does not repair quotations, invent missing facts, move prose into evidence-gap fields, rewrite semantics, or accept repeated obligations. Retained-result validation reconstructs each stage from those raw responses.
# Existing DashScope verifier

The follow-up candidate has a separate, disabled-by-default financial model pair; see [ADR-001](../../../docs/decisions/ADR-001-finance-only-cloud-model-pair.md). This legacy CLI still tests its explicitly injected legacy providers. Do not mistake its results for tests of the new production adapter or an enabled financial configuration.

The canary permits the exact configured Beijing OpenAI-compatible endpoint `https://dashscope.aliyuncs.com/compatible-mode/v1` for the existing Qwen verifier. This endpoint is documented in [Alibaba Cloud Model Studio](https://www.alibabacloud.com/help/tc/model-studio/model-calling-in-sub-workspace). No wildcard hosts, alternate paths, new account, or provider reconfiguration are permitted by this guard.

## Actual-output review boundary (2026-09-06 UTC)

Historical technical acceptance is not semantic acceptance. Human/Fable review of the retained synthetic earnings outputs identified invented prose arithmetic, wrong calculation attribution, irrelevant counterevidence and internally contradictory prose that the verifier had labeled supported. Those receipts remain immutable; they do not establish launch readiness for the fourteen capabilities.

Commits `2031857` and `388c755` add scoped missing-calculation context, explicit machine-reference membership checks, scoped unique missing-evidence aggregation, stricter instructions and captured-failure regression tests. These mechanical checks do **not** prove the meaning of a prose claim, counterevidence relevance or source-to-value support. The two earnings calls on `388c755` still produced one technical failure and one technically completed but manually unacceptable report. No automatic retry, semantic repair, source rewriting or relaxed evidence gate was used.

Native structured-output assessment (read-only; not implemented): the current `GenerateRequest` and `OpenAICompatProvider` do not send `response_format`. [DeepSeek JSON Output](https://api-docs.deepseek.com/guides/json_mode/) documents `json_object`, which constrains JSON syntax and may still return empty content; it does not establish semantic correctness. [Qwen structured output](https://www.alibabacloud.com/help/en/model-studio/qwen-structured-output) distinguishes JSON Object from schema-constrained output and limits schema support to specified model series. Support must not be assumed for the configured `qwen-plus` alias. A one-extra-call structure-only repair would require a changed call budget and audited trace contract, and could not safely fill unknown basis/date/value or repair false reasoning. Neither format mode nor structure repair is a substitute for choosing and benchmarking a model service that meets the actual evidence task.
