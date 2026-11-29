# Temporary HTTPS archive selection for isolated review

Proposed: 2026-11-29

Status: Proposed; corrected-runner qualification pending.

## Intended design

The runner image supplies available, signed Ubuntu repositories. Isolated review
installs Playwright's declared system packages and browsers, then completes every
selected check within the existing allowances.

## External limitation

The [first extension review](https://github.com/pufflyai/prompt-studio/actions/runs/46242350795)
failed before tests after roughly 13 minutes of APT setup. Ubuntu archive and
security HTTPS endpoints returned `Could not wait for server fd - select (11:
Resource temporarily unavailable)` for repository indexes and `libspeex1`.
Failed index refreshes left the installer using a stale package version.
The repository cannot repair those external endpoints.

[ADR 0134](0134-temporary-ci-ubuntu-archive-mirrors.md) excludes Azure globally
because an earlier transfer trickled without triggering APT failover. That
workaround remains applicable to ordinary CI. For this incident, Azure serves
fresh Noble indexes and the current indexed `libspeex1` archive, whose SHA256
matches the index. The obsolete package URL from the failed cached index returns
404; this is not proof that a fresh APT update fails.

## Temporary workaround

After shared CI setup, the isolated-review prerequisite step replaces only its
runner-local `/etc/apt/apt-mirrors.txt` with
`https://azure.archive.ubuntu.com/ubuntu`. The unchanged Playwright installer
performs its normal index refresh and package resolution. This uses the
[runner image's existing mirror-list mechanism](https://github.com/actions/runner-images/blob/main/images/ubuntu/scripts/build/configure-apt-sources.sh).
Repository signatures, keys, package declarations, tests, assertions, platforms,
budgets and execution allowances remain unchanged. No retry or fallback loop is
added. Ordinary CI and local development retain their existing configuration.

The corrected prerequisite step must pass on its first execution, and each
requested full review continues through all selected tests and cleanup.

## Limitations

Azure remains an external dependency and may exhibit the slow-transfer behavior
recorded in ADR 0134. This narrow override does not establish general Azure
reliability or replace that ADR's broader policy. Successful prerequisite setup
alone does not certify the tests or full review.

## Removal

Owner: release-pipeline maintenance, PS-1408
(`01a22240-85f4-7954-9a17-948acd25fff3`). Remove the isolated-review override once
the runner's archive/security endpoints are healthy and an ordinary first-attempt
complete review succeeds with the shared mirror policy, including browser setup,
all selected tests and cleanup. Reassess both mirror workarounds when upstream
resolves the availability and slow-transfer incidents; do not add reliability
loops or retries as qualification.
