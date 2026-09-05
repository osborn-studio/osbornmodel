# F2 extraction provenance

Verified local repository HEAD and clean worktree at the requested commit. Extraction read Git blobs from commit 49c72dd654204251a38de06cdd85e84dde2b287d, never a runtime filesystem dependency.

Upstream blob SHA-256:
- src/lib/research/onepager-contract.ts: `8c84eda93254602db8a97e39d6c5eaec059fd741fab9f6614b74ec2ba5e76fc5`
- src/lib/research/update-contract.ts: `b4a677b711d8843762083a657e5dc2b823f600d57241907ba9b5015a3f9a1fba`
- src/lib/research/fixtures/company-onepager-demo.json: `c731c744326e27a1cfb08a88dad36a1ee9a513a8da6471bf6416691c78a25d18`
- src/lib/research/onepager-contract.test.ts: `dcbc020f1ff5fe7aee458471b3f4879edcc239a8394f691a225fc75e37dbc117`
- LICENSE: `e810e45844a8e38c14c3098b2f086b5a9a10843bc0745e06982215724335dc48`

Only company build/validation helpers and SourcedObservation/SourcedNote types were extracted. Industry code, research update logic, Alpha application, document generators and providers are excluded. Fixture and LICENSE are unchanged; four company tests are extracted with import paths adapted.

The host adapter adds strict schemas, real dates, source registration, total content limits, input pointers, optional verified scalar Model references, escaped deterministic HTML, and F0 durable run storage. No financial calculation or fact generation occurs. Currency is explicit; measurement units and periods remain on each observation.

The manifest digest hashes ordered filename + NUL + raw file bytes + NUL for each listed file. It covers the extracted contract, types, fixture, adapter and runtime. Migration 0022 pins the same digest. MIT notice must accompany redistribution.
