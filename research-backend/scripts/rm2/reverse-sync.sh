#!/usr/bin/env bash
# Retired after RM-3B. The historical cloud-SQLite-to-Mac implementation is
# preserved in Git history (introduced by PR #41), but is no longer a valid
# production rollback path once PostgreSQL becomes authoritative.
set -euo pipefail

echo "REFUSED: SQLite-to-Mac reverse sync retired after RM-3B PostgreSQL cutover." >&2
echo "Use docs/runbooks/research-backend-cloud-rollback.md; never repoint production to Mac or quick tunnel." >&2
exit 78
