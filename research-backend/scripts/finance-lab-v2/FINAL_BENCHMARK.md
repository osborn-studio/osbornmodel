# Research14 cloud benchmark — not release acceptance

Date: 2026-09-06 UTC. The fourteen research capabilities must remain closed. This evidence does not establish that all 29 Finance Lab skills are complete or usable. Availability of the other fifteen capabilities is a separate owner's release decision.

## Fixed-source coverage

Final tested research source: `388c7553a268695eac055dbfed8665c7520a51dc`.
SHA256 of `git archive <commit> research-backend`: `d823fff9cb2089fdfda2904c0c132ed7af623d72d1671cba1e35c29611c6dd5b`.
Existing configured models: primary `deepseek-chat`, verifier `qwen-plus`, both through the existing OpenAI-compatible providers. These are configured identities; the current provider interface does not retain the service's response-level model identifier or billing usage.

Execution used Node 22.23.1 inside the existing cloud container, with immutable source copied to a new private `/tmp` directory and existing dependencies linked. No production code overwrite, worker/job submission, database mutation, tenant/account operation, provider configuration change, rollout or flag change occurred.

| Capability | Actual source | Technical outcome | Acceptance boundary |
| --- | --- | --- | --- |
| equity.stock-analysis | `f6b7203`, baseline + edited | 2 completed; margin .20 → .16 | Historical technical receipts only; not rerun on final source and no semantic acceptance |
| research.earnings-commentary | `388c755`, baseline + edited | Baseline completed; edited `UNDECLARED_PROSE_REFERENCE` | Baseline manually rejected for semantic defects below |
| research.company-deep-report | `388c755`, baseline | `UNDECLARED_PROSE_REFERENCE` | Prose referenced IDs not declared by its item |
| research.diligence-report | `388c755`, baseline | `UNSUPPORTED_CLAIM` | Reviewer conflict; some reviewer reasoning is itself questionable |
| research.industry-onepager | `388c755`, baseline | `UNKNOWN_REFERENCE` | Reviewer cited source IDs outside this packet |
| research.industry-deep-report | `388c755`, baseline | `UNSUPPORTED_CLAIM` | Reviewer conflict; reviewer also used the wrong cash-conversion denominator |
| research.initiating-coverage | `388c755`, baseline | Completed | Manually rejected for semantic defects below |
| research.industry-commentary | `388c755`, baseline | `UNKNOWN_REFERENCE` | Reviewer cited source IDs outside this packet |
| research.event-commentary | `388c755`, baseline | Completed | Manually rejected for semantic defects below |
| research.value-chain-report | `388c755`, baseline | `INVALID_DATE` | Extracted event period was not a real ISO calendar date |
| research.thematic-report | `388c755`, baseline | `INVALID_MODEL_JSON` | Extraction was not one valid JSON object |
| research.policy-report | `388c755`, baseline | `UNSUPPORTED_CLAIM` | Reviewer reported conflicting/unsupported claims |
| research.macro-report | `388c755`, baseline | `INVALID_INPUT` | Reviewer emitted an unsupported finding verdict |
| research.industry-strategy | `388c755`, baseline | `MISSING_ASSUMPTION` | Assumption-labeled item did not identify its assumptions |

This is actual coverage across explicitly identified source versions, not a claim that fourteen capabilities passed one final-source benchmark. The remaining-twelve batch intentionally used baseline only, not perturbations or retries. All twelve were attempted: 2 technically completed, 10 failed, 30 provider calls, 238,000 **requested maximum output tokens**, about 6m47s wall time. Actual billed token usage is unavailable. No transport failures were recorded. Technical acceptance required deterministic provenance/arithmetic validation and declared checks; it did not establish semantic acceptance.

The immediately preceding two earnings batches were also bounded: `2031857` used 3 calls / 23,000 requested tokens and both cases failed; `388c755` used 5 calls / 40,000 requested tokens, one technically completed and one failed. No automatic retries were used. Prompt-only iteration stopped after that final pair.

## Manual review of every final-source completed result

### Earnings baseline

Correct: retained revenue120 and prerelease consensus110 support the +10 million difference; operating margin .20, net margin .10 and cash conversion1.5 are arithmetically correct. No new YoY20/20% calculation or invented service-attribution assumption appeared.

Still unacceptable:

- `a3` twice states/questioningly repeats that cash flow18 is below income12 before correcting itself. The verifier labels the whole item supported.
- `a5.counterevidenceFactIds` points to the revenue consensus, not the customer-substitution evidence relevant to recurring-service durability.
- `a1` explains unavailable prior comparisons through missing prior profit/cash-flow inputs rather than accurately preserving the revenue comparison-period limitation.
- Supported-looking prose and reviewer judgments therefore exceed what the mechanical checks establish.

Output hash: `56ab8cf341bd44309d986e884ed1b1805145dfdf10af5e717ea228e320053b1b`.

### Initiating coverage

Correct: historical revenue120 remains distinct from the supplied FY2026 revenue scenarios120/138/150; cash conversion18/12=1.5 is correct. Valuation remains unavailable without its inputs.

Still unacceptable:

- `f1` and `f6` duplicate the same FY2025 revenue, with an added comparisonPeriod on one copy. Deterministic arithmetic correctly marks relevant ratios ambiguous rather than choosing a copy.
- `a1` then falsely attributes unavailable FY2025 margins to absent FY2024 profit/cash-flow data. Those are not required for current-period margins; the actual obstruction is duplicate extraction.
- `f13` changes lack of established contract lock-in into “not contractually locked in.” The verifier incorrectly describes that as exact source support.
- `a2` says forecast scenarios have an actual-results source, despite the source explicitly labeling them user assumptions, not actual results.

Output hash: `bcc409baecfb75d881a5913a845e0f5eee0f75997b00eef2782f0cd84473a2bb`.

### Event commentary

Correct: the certification announcement is dated February28 and the -4% return observation March1. The reviewer appropriately marks one weak business-impact mechanism uncertain; the result propagates that uncertainty.

Still unacceptable:

- `f2` assigns February28 to RACK's confirmation without an explicit date for that confirmation in the supplied sentence.
- `f4` uses March1 for the annual disclosure even though the retained document date is February1. Reviewer reasoning acknowledges February1 yet labels the mismatched fact supported.
- `a4` treats no observed customer loss as the strongest counterevidence rather than a limitation of observation.
- `a5` turns “does not establish event causality” into an affirmative claim that attribution is denied / the return is merely coincidental.
- `a1.missingEvidence` is empty while its statement describes several missing pieces. The reviewer incorrectly states those gaps are in the field.

Output hash: `2dfaecfe6b0a5aa174c8a9341f9552cca4f9bb3b9b6dde11e021e9e0dccdf977`.

## Reviewer failures are not all primary failures

The diligence reviewer rejected the distinction between expansion lead time and sales/switching time as unsupported narrowing. That rejection is at least questionable; it must not automatically be counted as proof that the primary is wrong. The industry-deep reviewer described cash conversion as18/120=15%, using revenue instead of net income. Other reviews emitted unknown source IDs or unsupported verdict values. These observations show both false acceptance and possible false rejection, not merely formatting instability in the primary.

## Implemented fixes and rejected shortcuts

Accepted material findings from the actual-output review: comparison-period/prose arithmetic mismatch, unneeded attribution hypotheses, irrelevant or omitted counterevidence, malformed missing-calculation context, ambiguous/redundant gaps, and non-target extraction drift.

Implemented in `2031857` / `388c755`: preserve entity/period for missing company ratios; include that context in their IDs; verify explicit prose machine-reference membership; centralize scoped exact-deduplicated missing-evidence aggregation and revalidate it on retention; add precise field/qualitative/period/numeric/counterevidence instructions; record unchanged-source extraction drift as an observation, not stability proof; preserve actual failed responses in regression fixtures. No new pure module or output schema field was added. Unused destructuring warnings were removed without changing retained field ordering.

Rejected shortcuts: automatic prior matching by metric/entity, a regex pretending to validate all financial numbers or meaning, mandatory use of every source, blanket prohibition of the same fact in support and counterevidence, source-hash caches, inferred dates/basis/values, automatic prose-to-gap repair, weakened arithmetic/quote validation, and retries until a passing sample appears.

Mechanical tests after the last implementation: 640 passed, 10 existing skipped across the backend; 90 Finance Lab tests; TypeScript passed. These tests do not override the real-output findings above.

## Model-service decision, not another prompt loop

The current provider request exposes only system/prompt/maxTokens and does not send `response_format`. The least invasive formatting option would be optional native JSON Object mode; it would reduce syntax/fence failures but cannot constrain financial meaning or source-to-value support. [DeepSeek's official JSON documentation](https://api-docs.deepseek.com/guides/json_mode/) does not establish strict schema support for the configured path. [Qwen's official structured-output documentation](https://www.alibabacloud.com/help/en/model-studio/qwen-structured-output) lists specific schema-capable model series; support cannot be assumed for the current alias.

A single structure-only repair call would require a separately authorized changed call budget and an auditable original/revised trace contract. It could not safely fill an unknown basis, choose a date, repair a false financial claim or rewrite counterevidence. It is not the remedy for the observed semantic failures.

Recommended next decision: select explicitly supported cloud model identities for primary extraction/synthesis and a genuinely independent reviewer, then rerun frozen positive/perturbed/conflicting cases under the same strict gates. Evaluate both erroneous acceptances and erroneous rejections; require human/Fable review of the actual outputs. Do not change provider accounts or configurations implicitly, do not release these fourteen on the strength of JSON validity, and do not claim all29 complete.

## Evidence retained outside the checkout

Local root: `/Volumes/AIMATE_WORK/Developer/CodeX/OsbornModel/osstack-evidence/finance-lab-v2/`.

- `cloud-coverage12/`: all twelve receipts, plan, summary, both completed full results (including actual sources and all modelTrace stages), and thirty raw responses with provider/request/response hashes in `model-responses-without-duplicated-requests.json`.
- `cloud-earnings6/`: final pair summary, completed baseline full result, rejected edited synthesis response.
- `cloud-earnings5/`: prior failing pair plan, receipts, summary and complete synthetic request/response files.
- Earlier `cloud-diag3/` and `cloud-stock4/` remain immutable historical evidence.

Full synthetic request/response files remain in the cloud container under `/tmp/osborn-finance14-388c755-earnings6/{results,coverage12}`. No credentials, environment values or raw transport error bodies were copied. Evidence files are private local artifacts, not user-published reports.
