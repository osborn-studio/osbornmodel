# Validation and release boundary

Validated with Node 22.23.1, matching CI.

- Full Vitest regression: 234 files, 2,594 tests passed. Three opt-in tests skipped by default; both browser editor suites are run separately. The unrelated Buffett cloud database integration test remains opt-in.
- Next.js production build passed; ESLint completed with zero errors and existing repository warnings.
- Secret scan and git whitespace checks passed.
- Real Chromium earnings-quality component: independent Apple/synthetic expected results, edited facts, empty and invalid inputs, service error, export, keyboard focus, and four viewport widths.
- Real browser testing uses only the dedicated disabled synthetic account. Temporary exact grants are revoked and the account is disabled/banned afterward. No real member permissions are changed and no paid generation is started.
- Authenticated flows cover one destination per capability, search/category/back/focus, session-memory draft restoration, actual earnings calculation/export, persisted base and extended Finance samples, legacy saved-run links, saved-run history, and denial of held research workspaces. Bespoke workspaces are checked at 390 and 1440 pixels; directory and quality at 320, 390, 768 and 1440.

Candidate and production receipts, screenshots and actual Fable responses are kept in the task evidence directory outside Git. The deployment is promoted only after the candidate browser checks pass. The prior production deployment dpl_HJby8ff1QTFv1rDcZu28qaCXtDUK remains the rollback target.

No engine, API contract, database migration, backend deployment, or enabled-skill flag changes are included. The fourteen research capabilities already held in production remain disabled.

## Dependency gate

The required CI audit exposed existing high/critical advisories. Next and eslint-config-next were updated from 16.2.12 to 16.3.4; sharp to 0.35.4 and js-yaml to 4.3.2. These satisfy the maintained upstream fixes ([Next advisory](https://github.com/vercel/next.js/security/advisories/GHSA-2xp9-vwfh-vxw4), [sharp advisory](https://github.com/lovell/sharp/security/advisories/GHSA-rgj7-g3m4-5g8c), [js-yaml advisory](https://github.com/nodeca/js-yaml/security/advisories/GHSA-2883-xcg3-v3hh)). The high/critical audit gate passes. The existing moderate Vitest development-server/mocker advisory remains; test-framework major migration is outside this UI release, and production has no Vitest server. No audit exception or CI gate relaxation is added.

Next 16.3 checks the whole TypeScript program. The Vercel upload contains only the portal, while several tests import fixtures from the sibling research-backend checkout. Cloud builds use tsconfig.build.json to check production sources; local/CI builds keep the original full tsconfig, so cross-repository tests remain typechecked and run in CI. Type checking is not disabled.
