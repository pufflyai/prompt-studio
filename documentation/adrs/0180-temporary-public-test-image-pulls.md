# Temporary Docker configuration for public test images

Proposed: 2026-12-16

Status: Proposed, pending hosted qualification.

## External limitation

Hosted tests should pull public images with the runner's default Docker setup.
[The integration job](https://github.com/pufflyai/prompt-studio/actions/runs/49894027276/job/153773623436)
reported an authentication failure for PostgreSQL, and [the same tests on main](https://github.com/pufflyai/prompt-studio/actions/runs/49898523361)
hit Docker Hub's failed-login limit while fetching Bun. The workflow does not
log in to Docker Hub. We cannot repair credentials on hosted runners or
change Docker Hub's limits.

## Temporary workaround

Give the Linux test steps that use public images their own Docker configuration
directory in runner temporary storage. This lets Docker request anonymous
pulls without using the runner account's registry settings. Keep the existing
images, tests, and failure handling. Release publishing and developer machines
keep their own settings. Anonymous rate limits and registry outages can still
block tests.

## Removal

Remove the test overrides when default hosted pulls work reliably again or
the repository provides authenticated pulls. Verify the PSX integration and
packaged publishing tests on fresh Linux runners with the replacement setup.
