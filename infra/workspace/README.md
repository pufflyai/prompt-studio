# Test and preview workspaces

Users manage project templates in `.pstdio/cloud.json`. Define either entry
independently. Save a working copy or commit it to share with teammates.
A repository with Make targets can use this example. Its preview server
should listen on `127.0.0.1:$PORT`.

```json
{
  "tests": {"name": "docs-tests", "command": "make test", "cpu": "1", "memory": "1Gi", "diskGiB": 4},
  "preview": {"name": "docs-site", "command": "make serve", "port": 3000, "cpu": "1", "memory": "1Gi", "diskGiB": 4}
}
```

The [deployment](../terraform/README.md#project-tests-and-previews) provides a
shared runtime and resource limits. The gateway reports these limits at
`GET /v1/workspaces/jobs`. Cloud Control reads the selected revision, checks
the template and uploads the snapshot through an account-scoped transfer.
It sends the definition and source SHA-256 to `POST /v1/workspaces/jobs`.
The gateway validates the request and reuses or creates a controller version
for that runtime and resource configuration. Project names, commands and
source URLs stay out of the shared catalog. The gateway starts a normal workspace
under the signed-in account. The process verifies the source, runs the command,
then publishes the log and result before exiting. Each run has a fresh checkout.
Preview access opens after the declared port accepts connections.

## Smoke test

Sign in with Cloud Control. Inspect the selected files and the Git history of
the candidate and comparison base for secrets before uploading either snapshot.
Use a repository that has the required template at the chosen commit.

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

Prompt Studio's [project templates](../../.pstdio/cloud.json) run the Bun P0 suite
and build its dashboard with a temporary standalone API. Check the Home
extension loads. The sandbox image has no Docker daemon. Suites requiring
Docker need an appropriately equipped and approved environment.
