#!/usr/bin/env bash
set -euo pipefail

# The Cloud controller needs the upstream account-scoped activity routes.
# Bundle the chart from the exact source revision used for the controller image.
pocketcoder_revision=5c969931872bd442335474e43112291d7af6a04c
pocketcoder_version=0.15.5-post.5c969931
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
destination="${1:-$PWD}"
mkdir -p "$destination"
destination="$(cd -- "$destination" && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT

git init --quiet "$scratch/upstream"
git -C "$scratch/upstream" fetch --quiet --depth 1 https://github.com/pufflyai/pocketcoder.git "$pocketcoder_revision"
git -C "$scratch/upstream" archive FETCH_HEAD deploy/helm/pocketcoder | tar -xf - -C "$scratch"

cp -R "$script_dir/prompt-studio-cloud" "$scratch/cloud"
mkdir -p "$scratch/cloud/charts"
helm package "$scratch/deploy/helm/pocketcoder" \
  --version "$pocketcoder_version" --app-version "$pocketcoder_version" --destination "$scratch/cloud/charts"
helm package "$scratch/cloud" --destination "$destination"
