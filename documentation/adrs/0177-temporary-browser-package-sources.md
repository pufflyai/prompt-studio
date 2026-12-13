# Temporary Ubuntu package source selection for browser setup

Proposed: 2026-12-13

Status: Proposed, pending hosted qualification.

## External limitation

Playwright should install its declared dependencies on a stock hosted runner.
In [review job 151169031908](https://github.com/pufflyai/prompt-studio/actions/runs/49141977883/job/151169031908),
APT failed while fetching Microsoft's Noble index with HTTP 403. None of the
browser dependencies use that repository. We cannot repair the runner image
or the external service.

## Temporary workaround

For browser provisioning on disposable Ubuntu hosts, restrict APT to the image's
Ubuntu sources. Restore the normal source list when the step exits. Retain
signature checks, Playwright's own dependency install and [ADR 0170](0170-temporary-isolated-review-apt-mirror.md)'s
isolated review mirror. Missing Ubuntu packages or an unavailable Ubuntu
mirror still fail the step. The installer cannot use third-party packages.

## Removal

Release pipeline maintainers should retire the source filter once the hosted
image no longer includes the failing feed or the provider restores reliable
access. Verify a fresh review and packaged CLI job with default source selection.
