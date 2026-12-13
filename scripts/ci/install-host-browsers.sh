#!/usr/bin/env bash
set -euo pipefail

# Playwright runs apt-get via sudo. Scope the image's source fragments to Ubuntu
# for this step, leaving its main sources.list and signature checks intact (ADR 0177).
sources=$(sudo mktemp -d /etc/apt/browser-sources.XXXXXXXX)
config=/etc/apt/apt.conf.d/99pstdio-browser-sources
trap 'sudo rm -f "$config" && sudo rm -rf "$sources"' EXIT
for source in /etc/apt/sources.list.d/ubuntu*.{sources,list}; do
  if [[ -f "$source" ]]; then sudo ln -s "$source" "$sources/"; fi
done
printf 'Dir::Etc::sourceparts "%s";\n' "$sources" | sudo tee "$config"

if [[ "${GITHUB_JOB:-}" == isolated_review ]]; then
  # Temporary isolated-review mirror selection (ADR 0170).
  printf '%s\n' 'https://azure.archive.ubuntu.com/ubuntu' | sudo tee /etc/apt/apt-mirrors.txt
  browsers=(chromium firefox)
  if [[ "${REVIEW_WEBKIT:-}" == true ]]; then browsers+=(webkit); fi
  bun run --cwd packages/e2e playwright install --with-deps "${browsers[@]}"
  sudo apt-get install -y openbox x11-utils
else
  bunx playwright@1.60.0 install --with-deps chromium
fi
