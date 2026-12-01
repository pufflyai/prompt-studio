# Temporary fresh Terraform provider download

Proposed: 2026-12-01

Status: Accepted; isolated native mirror init, validate and plan passed. Hosted validation pending. Owner: PS-1432.

## Intended behavior

Terraform installs the pinned, signed DigitalOcean provider and verifies its
committed dependency lock before validating the complete synthetic cloud plan.

## External limitation

[Dry run 46613152711](https://github.com/pufflyai/prompt-studio/actions/runs/46613152711/job/142523777735)
failed provider installation with GitHub HTTP 618. The same provider installed in
[dry run 46570131273](https://github.com/pufflyai/prompt-studio/actions/runs/46570131273/job/142379172918).
GitHub release downloads redirect through short-lived signed URLs. A retained
genuine download URL reproduced `618 jwt:expired` after its JWT expired; an
equivalent percent-encoded blob path forced a cold CDN lookup. The same encoding
with a fresh signed URL returned the original archive with the committed Linux
SHA-256 digest. The provider and module did not cause this transport failure.

## Temporary decision

Only the synthetic validation job downloads the pinned provider through a fresh
release URL, using a unique query per invocation. Verify the archive against the
exact provider's committed `zh` checksums before placing it in a private Terraform
filesystem mirror. Terraform then runs its original init, validate and plan with
the committed provider selection. Init may add its platform's derived `h1`
checksum to the runner's disposable lock file: validate checks the extracted
provider with that checksum, while `zh` checksums authenticate the original ZIP.
These generated runner changes are never committed. Each download runs once;
failures remain blocking.

## Limitations

The mirror avoids stale signed redirects, not GitHub or network outages. It
trusts the committed provider lock, whose checksums were recorded from the signed
provider release. Provider upgrades still require normal lock regeneration and
review. Deployment initialization is unchanged. No test, workload, assertion,
platform, execution allowance or benchmark changes.

## Removal

Remove the preparation script and validation-only mirror configuration when
Terraform's adopted registry download transport obtains fresh GitHub signed
redirects without accepting an expired cached redirect, demonstrated by a cold
hosted provider installation with the same committed checksum verification.
PS-1432 owns this validation transport and removal check.
