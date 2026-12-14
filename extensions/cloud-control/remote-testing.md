# Run project tests and previews

Sign in to your deployment under **Settings → Cloud**. Leave the manual
controller, template, storage and preview helper settings at their defaults.
Run these commands from a linked project with Cloud Control installed.

```sh
pst pstdio.cloud-control status
pst pstdio.cloud-control run --ref HEAD --wait false
pst pstdio.cloud-control runs show --run-id <runId>
pst pstdio.cloud-control preview run --ref HEAD
pst pstdio.cloud-control preview open --workspace-id <workspaceId>
pst pstdio.cloud-control runs cancel --run-id <previewRunId>
```

Check the files and Git history of the candidate and comparison base for
secrets before uploading. Omit `--ref` to include uncommitted changes and
non-ignored new files. Select another checkout with `--path`.

The selected checkout supplies `.pstdio/cloud.json`. Its `tests` and `preview`
entries each specify a template `name` and shell `command`. Preview servers
listen on the template's `PORT`. Override the command with `--command`. The
deployment operator registers both profiles and their resources in
[Terraform](../../infra/terraform/README.md#project-tests-and-previews).
Check the names and active versions with `status`. Access to the machine list
alone does not establish that the deployment accepts jobs.

Each run starts one disposable workspace on the account's normal controller.
Track it in Cloud Control by the returned environment or workspace ID. The
collector saves the terminal result and full log after the command exits.
Use `runs show` with the original ID to resume collection. Use `runs cancel`
to stop your own running command. Maximum command duration is 90 minutes.

Open a preview after the application starts listening. If it is still starting,
retry the open command. A private browser link lasts at most 60 seconds. Reopen
the same running workspace for another link. Keep links out of logs and PRs.

## Operator connection setup

The following settings apply only to an explicitly configured controller.
For a manual preview, set **Preview URL helper** and pass the server command
with `preview run --command`. Reusing or keeping environments is available
only on this path.


Provision a PocketCoder deployment separately: a controller with the
`remote-tests` template, a Cloud Storage bucket and a URL signer account.

Connections are global on this device. Configure them once through any local project; changing or revoking them affects all projects that enable the extension.

1. Configure the test runner connection with the controller URL and a
   finite machine key for the `remote-testing` principal. The host keeps the key; it never
   reaches settings, the repository or a test environment.
2. Set the test template version and command in Cloud Workspaces settings.
3. For locally signed storage URLs, set the bucket and signer account and run `gcloud auth application-default login`. Your account needs object access to the bucket and permission to sign as the signer account. The cluster stage grants both to `remote_test_developers`.

When updating an existing installation, let active runs finish collecting in the previous extension. Disable the previous extension after collection. Re-enter the test runner connection in Cloud Workspaces and set the project defaults there. Move approved branch template files to the new extension's `branch-templates` project folder where the deployment requires them. Cloud Workspaces starts its own test environments. Previously collected logs are readable at their saved paths.

Equipped test environments are Linux amd64 workspaces with Bun, Git, strace, Chromium, Docker CLI and Compose. Each has its own Docker daemon, workspace volume and image store. Uploads preserve self-contained Git history and comparison refs without host Git configuration, hooks or credentials. Clean `--ref` runs preserve the exact commit; working-tree edits become a child commit. Agent tests, including `test:review`, primarily run here. See [Docker test runtime setup](../../documentation/guides/development/0024-cloud-test-workspaces.md) to upgrade an older deployment.

Set the session service's `process.env.HOME` to `/workspace` and
`process.env.POCKETCODER_SESSION_DIRECTORY` to `/workspace/.pocketcoder-sessions` in the
approved runner templates. The service starts with its declared environment; an image's
`ENV HOME` does not configure it. Browser installers use the home directory for caches.
The memory-backed `/tmp` is only 256 MiB and cannot hold a downloaded browser alongside
the producer journal. Keep both browser caches and that journal on the workspace volume.
Apply these values to the published default template and both approved branch bases.

For branch launches, install approved rendered manifests as `branch-templates/tests.json` and `branch-templates/preview.json` in this extension's project storage. If the deployment uses a separate template publisher, configure its connection with a finite `templates:write` key scoped to `remote-tests-branch` and `prompt-studio-preview-branch`. Configure the runner key to launch both branch families. Both keys stay on the Prompt Studio host.

Source history covers the selected candidate and comparison base, with refs pointing into those histories. The default base is `origin/main` (then local `main` or `master` when available). Choose a named branch, tag, custom ref or commit SHA; resolve HEAD-relative expressions to a SHA on the host. Pass `--base <ref>` to the remote command for another comparison base, and use the same base in `test:review`. Fetch it on the host before upload. Unrelated workspace branch histories stay on the host.
