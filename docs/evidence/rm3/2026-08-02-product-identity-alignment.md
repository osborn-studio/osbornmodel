# OsbornModel product identity alignment — 2026-08-02

## Result

The current user-facing and operator-facing identity is **OsbornModel**.

- All current Portal headers use `OsbornModel`.
- The Portal and Research package names are `osbornmodel-portal` and
  `osbornmodel-research-backend`.
- The skill catalog's displayed provenance and pack name use OsbornModel.
- The root, Portal, deployment, verification, Research deployment and osstack
  operator documents describe Vercel plus Tencent Cloud as production.
- EdgeOne, Mac launchd and Cloudflare quick tunnel are explicitly retired and
  prohibited as implicit rollback routes.

The GitHub repository slug remains `gilosbornhello/re-fund-ai` for integration
continuity. References to that slug are technical identifiers or historical
evidence, not the product name. A future repository rename is an independent
integration migration, not a text replacement.

## Verification

- Exact Node runtime: `22.23.1`
- Portal: 59 files / 538 tests passed; lint completed with zero errors; production
  build passed.
- Research backend: 61 files passed plus one intentionally skipped container
  test; 523 tests passed; TypeScript build passed.
- A dedicated identity guard fails if `RE-Fund-AI` returns to current Portal
  app/components/catalog surfaces.
- osstack loop `loop_89dfef75-f9e8-40d9-999b-b50dad2cd45a`: 1/1 task passed.

## Issue #2 disposition

Issue #2 must remain open until work packages 3, 7 and 8 have linked acceptance
evidence. This change aligns identity and prepares the final disposition; it does
not claim those owner/account/resource gates are complete and does not close the
issue early.
