# Test and preview workspaces

[Terraform](../terraform/README.md#project-tests-and-previews) publishes one pair of
templates per approved profile. A repository with Make targets can use this file
at `.pstdio/cloud.json`. Its server should listen on `127.0.0.1:$PORT`.

```json
{
  "tests": {"name": "docs-tests", "command": "make test", "cpu": "1", "memory": "1Gi", "diskGiB": 4},
  "preview": {"name": "docs-site", "command": "make serve", "port": 3000, "cpu": "1", "memory": "1Gi", "diskGiB": 4}
}
```

The account gateway advertises template pins at `GET /v1/workspaces/jobs`.
Cloud Control reads the project's commands at the requested revision. It uploads
the snapshot through an account-scoped transfer and submits the command, template
pin and SHA-256 to `POST /v1/workspaces/jobs`. The gateway starts a normal workspace
under the signed-in account. The process verifies the source, runs the command,
then publishes the log and result before exiting. Each run has a fresh checkout.
Preview access opens after the declared port accepts connections.

## Smoke test

Sign in with Cloud Control. Inspect the selected files and the Git history of
the candidate and comparison base for secrets before uploading either snapshot.
Use a repository that has the approved profile at the chosen commit.

```sh
pst pstdio.cloud-control status
pst pstdio.cloud-control run --ref HEAD --wait false
pst pstdio.cloud-control runs show --run-id <test-run>
pst pstdio.cloud-control preview run --ref HEAD
pst pstdio.cloud-control preview open --workspace-id <preview-workspace>
pst pstdio.cloud-control runs cancel --run-id <preview-run>
```

Check that both workspace IDs appear in Cloud Control. Verify the test exit
code and log, open the app before the private link expires and verify both
workspaces end. A starting preview can be opened again when its port is ready.

Prompt Studio's [profile](../../.pstdio/cloud.json) runs the Bun P0 suite
and builds its dashboard with a temporary standalone API. Check the Home
extension loads. The sandbox image has no Docker daemon. Suites requiring
Docker need an appropriately equipped and approved environment.
