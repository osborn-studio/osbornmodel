# OsbornModel Skill Playground redesign

User authorization: comprehensively redesign/refactor the website; consult Claude Fable 5.1 for GUI and UI-flow. OsbornHub discovers/distributes skills; OsbornModel lets humans try them with purpose-built controls.

## Acceptance and execution

1. One discovery catalogue derives a unique entry for each runnable/held skill. Runtime flags and existing grants produce separate ready/locked/unavailable states. No packaging score or CLI distribution interface. Verify uniqueness, runtime-flag and authorization parity with tests.
2. One responsive application frame, discovery screen and account/history navigation. Replace redundant page-level branding and cross-catalogue sections. Test search/filter/deep-link/back navigation, mobile overflow, focus/labels and actual copy.
3. Finance skills get their own workspace URLs and a progressive input/result/history workflow while reusing existing engines, sessions, persistence, evidence, replay and feedback. Legacy links preserve skill/runId and redirect to the canonical destination. Pending capabilities never execute.
4. Earnings quality becomes a mode of earnings interpretation; add human-editable financial facts and comparison inputs with advanced JSON retained for full control. Verify sample and changed-input calculations, failed validation, JSON export and unpersisted-result notice.
5. Reconcile remaining standalone applications with the shared frame and purpose-first instructions, refresh login and saved-run pages, and preserve all existing APIs/auth/version contracts.
6. Obtain actual Fable design/review response, run relevant tests plus lint/build/full regression and real browser flows. Stage, check authenticated cloud behavior, then publish the reviewed build and verify production. Preserve rollback deployment.

## Constraints

Existing grant and lifecycle checks, immutable engine releases, server-only formula boundary and existing storage contracts are preserved. Fourteen held research candidates stay disabled; no provider change or database migration. No fabricated runs, adoption figures or quality claims. Preserve dirty working copies; implementation uses an isolated branch based on main 968aff7.

Design and review evidence: ../../osstack-evidence/playground-redesign (from the containing workspace).
