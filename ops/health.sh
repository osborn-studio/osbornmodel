#!/bin/zsh
# Read-only cloud readiness check. Legacy launchd remains disabled.
# Production monitoring runs from GitHub Actions; this never starts a desktop
# service, changes a Vercel variable, or deploys a project.
set -eu
exec curl --fail --silent --show-error --max-time 15 https://research-api.osbornmodel.com/ready
