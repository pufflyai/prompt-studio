# Run remote tests and previews

This guide configures the test runner and preview commands in [Cloud Control](README.md).

A run uploads the working tree as Git sees it: committed files, uncommitted edits and new
files that are not ignored. It starts an isolated test environment, runs the test
command there, stops the environment when the run finishes, and saves the full log under
`.pstdio/extension-storage/pstdio.cloud-control/runs/`.

## Signed-in setup

Sign in under **Settings → Cloud** and run `pst pstdio.cloud-control status`.
Check for `available: true` before uploading anything. Workspace access alone does
not provide a test runner. If the deployment has no runner, an operator needs to
[enable the hosted service](../../infra/helm/README.md#optional-signed-in-test-runner)
and approve the account. Signing in again cannot add that service.

Leave the runner template, storage, Kito key and preview helper settings at their
defaults. The service selects both template versions and provides signed storage
URLs. Use `--ref <commit>` for an exact snapshot. Keep the same deployment and
account selected for collection and cleanup. After browser access expires, run
`pst pstdio.cloud-control preview open --workspace-id <id>` again. A browser
lease lasts at most 60 seconds and never extends the workspace lifetime.

The operator steps below apply only to explicitly configured connections.
The extension never switches to a different connection after a Cloud error.

## Collection

Prompt Studio collects results in the background after the CLI returns. If a runner disappears
without a final receipt, collection marks the run timed out after its command duration and the
existing 30-minute source-transfer and log-collection allowance. It then queues independent
workspace cleanup and log collection. The existing once-per-minute recovery schedule acts as a
fallback. An explicit `runs show` resumes collection for the saved run ID.

Confirmed runner timeouts save their actual result before shutdown or log-service retries. Cleanup
requires the durable timeout summary, including after a restart between intent and result writes.
A durable result checkpoint survives summary-write or ownership-release failures. Recovery also
completes cleanup and log intents if the worker is marked non-retryable. The original job result
and duration survive log backfill. Missing logs from unfinalized timeouts get a fixed 30-second
upload grace period, including a final read after restart.

Setup claims carry a finite recovery window. The next launch or the assigned recovery
schedule fences submission before cleaning interrupted setup. `runs show` and the collector wait
for setup activation or recover its expiry while preserving the setup's keep policy. The launcher
records workspace identity before asking PocketCoder to create it. When a launch reply is lost,
recovery looks up that exact workspace in this project and stops it. Controller expiry still applies
when Prompt Studio is offline.

Recovery checks controller state before retrying a stop. It reconciles expired claims saved by older
versions against the project's managed workspace inventory. Ownership stays held until cleanup
accepts the stop. Each rolling minute, the sweep admits at most 20 per-run jobs (eight cleanup,
eight log and four collection), leaving room for launches within the host's 60-job limit. Durable
cursors rotate admission when an earlier intent fails.

A kept environment stays open when the controller can confirm cancellation of its overdue request.
The claim remains held until a terminal receipt arrives. If an overdue submission has no receipt,
collection stops the workspace before releasing ownership because admission may still be in flight.
A documented `attachment.unsupported` registration rejection occurs before admission and releases a
reused workspace for another test while preserving the original error. Ambiguous responses and lost replies retain ownership and request
identity for reconciliation. A finished receipt retains the actual result.

`pst` records the calling agent's session automatically. Runs started outside a session have no
recorded session.

The result stores the last 60 lines of output, up to 16 KiB. The full uploaded log stays at the reported log path, including output from a single long line.

## Commands

```sh
pst pstdio.cloud-control status
pst pstdio.cloud-control run --path "$(git rev-parse --show-toplevel)" [--command "<cmd>"] [--wait false] [--keep-environment true]
pst pstdio.cloud-control runs list | show --run-id <id> | cancel --run-id <id>
pst pstdio.cloud-control environments list | create | stop --environment <id> | stop --all
```

## Operator-managed branch and workspace templates

Launch a test or preview from the CLI. Pass another repository or worktree with `--path`.

```sh
pst pstdio.cloud-control run --path /path/to/worktree --ref feature/my-branch
pst pstdio.cloud-control run --path /path/to/worktree --branch-template true
pst pstdio.cloud-control preview run --path /path/to/worktree --ref feature/my-branch
pst pstdio.cloud-control preview open --workspace-id <workspace-id>
pst pstdio.cloud-control templates branch --kind tests --path /path/to/worktree --ref feature/my-branch
```

`--ref` packages the named Git commit. With no ref, the launcher uses the current worktree, including uncommitted files that Git does not ignore. A branch launch publishes a version pinned to the source archive and starts it with that archive. Use `--command` if the workspace needs a different test command than the project default. Tests stop their machine after collection unless explicitly kept. Prompt Studio uses a build of the snapshot when the source is Prompt Studio itself, or opens the snapshot as a project in a pinned Prompt Studio release.

`templates branch` registers the version and returns its name. The launch commands also upload the source and start a workspace.

If the deployment uses a local helper, set **Preview URL helper** on the host before launching previews. It accepts one workspace ID as a command argument and prints JSON containing `url` and `expiresAt`. It must verify the target workspace, use HTTPS and bounded authentication, support extension assets, and expire sessions with the workspace. Keep ingress addresses, credentials and provider configuration outside the repository. The launcher checks for this helper before allocating a preview. The helper must provide an independent browser origin for each workspace. Opening one preview must preserve the routes and sessions of every other live preview.

## Operator-managed Kito previews

Enable **Kito API key** in Cloud Workspaces settings when the deployment manages source storage and preview links. The test runner connection publishes approved branch templates, signs run-specific source and log URLs, and opens previews. Host credentials stay outside cloud workspaces.

Each preview gets its own HTTPS hostname, cookie, dashboard login and application data. Run and open previews independently; there is no configured preview-count limit. Capacity depends on the deployment's compute, Gateway and certificate quotas. Opening the same workspace again creates a fresh one-use invitation without extending its existing session deadline. A new hostname can take several minutes to provision its certificate; `preview open` waits for verified HTTPS readiness and supports cancellation.

`preview run` returns `runId`, `workspaceId` and `template`. `preview open` returns `workspaceId`, `url` and `expiresAt`. Keep complete invitation URLs in private task evidence and share them only with the intended viewer. Invitation fragments disappear on sign-in. Session access ends at its recorded deadline or when its workspace stops. Kubernetes removes workspace-owned routes, Services and policies with the Pod; a durable certificate sweep also removes expired ingress and certificates after service restarts. Stop only an owned preview with `runs cancel --run-id <runId>` or `environments stop --environment <workspaceId>`.

Operators maintain the Kito bridge from this repository's [operator sources](operator/README.md). Existing previews using the old shared hostname can finish on that route; new previews use independent routes. A workspace launched with the old template must be relaunched to use isolated origins. Never reassign the shared route while a preview is running.

## Operator connection setup

Provision a PocketCoder deployment separately: a controller with the
`remote-tests` template, a Cloud Storage bucket and a URL signer account.

Connections are global on this device. Configure them once through any local project; changing or revoking them affects all projects that enable the extension.

1. Configure the test runner connection with the controller URL and a
   finite machine key for the `remote-testing` principal. The host keeps the key; it never
   reaches settings, the repository or a test environment.
2. Set the test template version and command in Cloud Workspaces settings. For deployment-managed storage, enable **Kito API key**.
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
