# Packaged research validation snapshot

The portal is deployed from `portal-v2` alone. Imports reaching into the sibling `research-backend` checkout would be absent from that upload. This directory packages exactly eight research modules and the provider **type contract**, preserving their original relative imports. Retention validation and rendering now import these shipped files; no source checkout, filesystem sync, local process, or provider router is needed at runtime.

These are byte-identical copies of this repository's newly written canonical `research-backend/src/finance-lab-v2/*.ts` modules and `research-backend/src/providers/types.ts`, not a separately maintained implementation. The allowlist excludes routers, provider implementations, jobs, network clients, credentials and configuration. The engine accepts an injected provider interface; portal retention calls validation/rendering, not model generation. The only external dependency in this snapshot is Node's crypto builtin. Do not edit the copies directly.

## Update workflow

From `portal-v2`, with Node 22:

```sh
node scripts/sync-finance-research-source.mjs
node scripts/sync-finance-research-source.mjs --check
node node_modules/vitest/vitest.mjs run tests/finance-lab-v2/research-source.test.ts
```

The script copies only the nine explicit files without rewriting bytes. It records sorted path/SHA-256 entries and a digest of their JSON encoding in `snapshot.json`. That content pin identifies exact bytes, not a claim that uncommitted canonical changes are reviewed. `--check` is read-only and fails on missing or changed files or manifest. The drift test also checks the dependency closure and portal-only retention imports. Canonical backend sources must be present for development sync/check/tests, but are not needed for the deployed application.

After canonical research changes settle, re-sync, review the generated diff, run retention/API tests and type checking, and commit the snapshot. The release owner must separately refresh the release manifest's packaged source paths/hashes and database identity pins before activation. This script does not edit those pins, migrate databases, change production configuration or deploy anything. The snapshot content digest is not a replacement for the release digest covering retention and catalog code.
