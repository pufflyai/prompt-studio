#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
bun ./scripts/release/align-release-baseline.ts
# `--nightly` versions main as a snapshot prerelease; the remaining steps are shared.
if [ "${1:-}" = "--nightly" ]; then
  bun ./scripts/release/version-nightly.ts
else
  bun ./scripts/release/scoped-changesets.ts version
fi
bun run --cwd scripts release:stamp-dates
bun run --cwd scripts release:platforms:sync
# update the lock file
bun install
bun run --cwd scripts release:lockfile:sync
bun run --cwd scripts verify:lockfile
