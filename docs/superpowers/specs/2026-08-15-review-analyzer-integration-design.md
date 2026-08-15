# Review Analyzer Skill: Hub integration and OsbornModel web runtime

- **Status:** Implemented; release verification pending
- **Date:** 2026-08-15
- **Owner:** OsbornModel
- **Upstream:** `https://github.com/buluslan/review-analyzer-skill`
- **Pinned upstream commit:** `45195e2cf9327e90458c962431b765949111c97d`
- **License:** MIT

## Objective

Collect the upstream Review Analyzer Skill into the private OSBORN Studio Skill Hub with immutable
provenance, then expose its useful review-analysis workflow through an authenticated OsbornModel web
application. The web runtime must preserve the skill's core product contract—22-dimension review
signals, VOC themes, strengths, pain points, anomaly signals, personas, and prioritized actions—without
executing an arbitrary local CLI or exposing provider credentials to the browser.

## Decisions

1. **Hub is the governance and release authority.** The curated skill lives in
   `osborn-skill-catalog/skills/ecommerce/review-analyzer/`; `osstack hub candidate` records the exact
   source reference and `osstack hub publish` runs the team release gate.
2. **The web runtime is a controlled TypeScript adapter, not a Python subprocess.** OsbornModel's
   existing portal → authenticated proxy → Hono research backend → configured LLM provider path is
   reused. Vercel never shells out to `claude`, `opencode`, or `lark-cli`.
3. **Input is user-supplied review data only.** The first web release accepts pasted text and local CSV;
   it does not fetch arbitrary URLs, call SellerSprite, or sync to Feishu. Those upstream capabilities
   remain documented but are forbidden on the hosted surface.
4. **Review text is untrusted data.** Prompts wrap it as JSON data and explicitly prohibit following
   instructions embedded in reviews. The backend enforces record, per-field, and aggregate size caps.
5. **No raw review persistence in this increment.** The synchronous result is returned with private,
   no-store semantics through the existing backend proxy. Run-history storage can be added only with a
   separate retention and deletion decision.

## Technical stack

- Portal: Next.js `16.2.12`, React `19.2.4`, TypeScript 5, Zod `4.4.3`.
- Service: Hono `4.12.33` on Node `22.23.1`, existing `LlmProvider` abstraction.
- Tests: Vitest `3.2.7`; Playwright `1.62.1` for the browser journey.
- Hub: OSStack `0.18.0`, `osborn-studio-skill-hub` at `b5a3ad5`, catalog at `6973ca0`.

## API contract

`POST /review-analyzer` on the research backend, proxied by authenticated
`POST /api/review-analyzer` in the portal.

Request:

```json
{
  "productName": "optional, 100 characters",
  "reviews": [
    { "text": "required, 3-1000 characters", "rating": 1, "date": "optional text" }
  ]
}
```

Limits: 2-60 reviews, at most 30,000 review characters in total. Ratings, when provided, must be 1-5.

Response:

- `metrics`: total reviews, rated reviews, average rating, positive/negative rating share.
- `executiveSummary` and `dominantSentiment`.
- `dimensions`: the canonical 22 dimensions, each with signals, confidence, and evidence.
- `themes`, `strengths`, `painPoints`, `personas`, `anomalies`, and `actions`.

The server normalizes and caps every output collection; malformed provider output fails closed with a
stable 502 response and never returns raw provider errors.

## User interface

- Route: `/review-analyzer`, authenticated with the existing session guard.
- Input panel: product name, paste area, local CSV picker, sample-data action, review count and limits.
- Results: KPI strip, executive summary, theme bars, strengths/pain points, anomaly cards, 22-dimension
  matrix, personas, and P0/P1/P2 action list.
- Responsive and keyboard accessible; loading, validation, success, and failure states use visible status
  text. CSV parsing stays client-side so the raw file itself is never uploaded.
- Discoverability: the Hub catalog skill routes to the workbench and the OsbornModel home page exposes a
  dedicated entry card.

## Security and privacy boundaries

- Require portal session and backend Bearer auth on every request.
- Never accept filesystem paths or remote URLs.
- Never execute content, shell commands, Markdown HTML, or tool instructions from reviews.
- Never expose `PRIMARY_API_KEY`, backend bearer tokens, SellerSprite keys, or Lark credentials.
- Use plain React text rendering for all model strings; no `dangerouslySetInnerHTML`.
- Stable public errors only; raw provider responses/errors stay server-side.

## Test strategy

1. Unit-test request validation, prompt-injection framing, metrics, schema normalization, and malformed
   model output.
2. API-test missing Bearer auth, missing provider, invalid payload, successful output, and secret-safe
   provider failures.
3. Portal-test CSV parsing and the authenticated proxy contract.
4. Run portal and backend lint/typecheck/test/build gates.
5. Run the Hub validator, scorer, full test suite, OSStack candidate/publish gates, and live API check.
6. Exercise paste → analyze → rendered insight results in a real browser at desktop and mobile widths.

## Success criteria

- The private Hub exposes `ecommerce.review-analyzer` with MIT provenance and an immutable pinned source.
- `https://api.osbornhub.com/api/skills/ecommerce.review-analyzer` reports the released version after CI.
- An authenticated OsbornModel user can submit review text or CSV and receive the complete normalized
  insight response through the visible workbench.
- All relevant repository tests, builds, security checks, browser checks, and OSStack proof gates pass.
