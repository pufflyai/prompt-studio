# Cloud Control

Manage workspace deployments, run repository checks, and open app previews. Install this user-scoped extension from source.

## Install

From the Prompt Studio checkout:

```sh
pst extensions add ./extensions/cloud-control --name cloud-control
```

## Connect a deployment

Sign in through **Settings → Cloud** or run `pst login`. The default deployment is `https://base.prompt.studio`. To connect to a self-hosted deployment, save its HTTPS origin in Cloud settings and sign in there. Confirming a switch signs out the previous account on this device and keeps local copies.

Run `pst pstdio.cloud-control deployed read` to check the selected deployment and its workspace templates. To see the current devices, open **Your devices** and select **Refresh**. If the deployment grants your Cloud account monitoring access, the same sign-in opens Relay monitoring and the deployment metrics. Check workspace job availability separately with `pst pstdio.cloud-control status`.

Cloud Control uses the extension ID `pstdio.cloud-control`. Previous installations keep their own settings, connections, templates and run history. Finish active runs there before disabling an old installation. Configure any operator connections in Cloud Control using the host's connection settings.

## Browse cloud workspaces

Open **Cloud Control** to see every connected workspace: the deployed controller and any local PocketCoder instances. Open a row to reach its workspace deployment page. A deployed workspace has **Monitoring**, **Machines**, **Templates**, **PSX extensions**, and **Users** tabs. On **Machines**, use **Filter** to combine State, Reason and Template rules. You can also launch or shut down a workspace. **Shut down workspace** is also available at the top of a machine's **Test output**, **Workspace logs** and **Monitoring** views.

## Deployment directories

Both tables load more rows as you scroll. Search and filters apply to the rows loaded so far.

**PSX extensions** lists the stable catalog at the selected deployment’s `/psx` endpoint. Each row shows the extension icon and latest stable version. Search by extension name, version, publisher, ID, or description.

**Users** lists personal accounts, including disabled accounts, in pages of 50. Google accounts show a profile picture when a supported image is available. Other rows use initials or a placeholder. The creation date comes from the sign-in profile. Last seen is the latest activity from a registered device. Missing profile or activity fields appear as a dash.

To enable Users, deploy the updated workspace gateway and Account Manager. Account Manager controls access to the directory through `WORKSPACE_USER_DIRECTORY_ACCOUNTS`, a comma-separated list of approved account IDs. Access is disabled by default. To revoke access, remove the ID from this list and restart Account Manager. It checks every page request, including requests made directly with a workspace grant.

Cloud Control also requires the operator to be in the gateway monitoring accounts. Removing someone from monitoring alone leaves their direct directory permission intact.

```sh
pst pstdio.cloud-control deployed psx-list
pst pstdio.cloud-control deployed psx-list --cursor <nextCursor>
pst pstdio.cloud-control deployed users-list
pst pstdio.cloud-control deployed users-list --cursor <nextCursor>
```

## Workspace Monitoring

Open a workspace deployment and select **Monitoring**. The cards show distinct PSX extensions with an available stable release and personal accounts in Account Manager. Accounts include disabled personal accounts and exclude team accounts. A missing metric appears as unavailable.

Use the time picker to select a rolling window from 15 minutes to 7 days or a fixed UTC interval within the last 7 days. Account and catalog counts and the Relay status badge are current. The cost chart always covers the calendar month.

The workspace charts show running counts over the selected range and a time series for each template, including templates that stopped running during the range. **Running nodes** shows Ready Kubernetes nodes over the same range. The shared workspace-job runtime is separated by the project template saved at launch. Jobs without a saved name retain the runtime label.

**Relay health** focuses on HTTP availability, sync and live delivery, request latency, failures, CPU and memory. The updated Relay and gateway provide process CPU as a percentage of one core over five minutes, and resident memory in MiB.

**Estimated monthly cost** accumulates estimated GKE VM compute since the start of the UTC month. The dashed forecast extends the average observed cost to the end of that month. This chart always covers the calendar month. Each hour uses its opening inventory, prorated for the current hour. The gateway queries up to 30 days of observations. When history is incomplete, the estimate fills gaps using the observed average. Missing or unsupported current inventory makes the forecast unavailable.

The estimate uses Google’s published on-demand E2 rates by machine type and region. It excludes disks, networking, billing discounts, and cluster management fees.

The workspace detail view and CLI workspace summaries use configured workspace rates for ready time. Set **Default workspace hourly rate (USD)** for one controller-wide rate or use **Workspace hourly rates (USD)** for rates by template, such as `{"app-preview": 0.22, "test-runner": 0.55}`. Each template rate applies to every version and to retained activity. Aggregate estimates with different template rates require activity by template.

Read workspace activity, account counts, and workspace details through the CLI.

```sh
pst pstdio.cloud-control deployed monitoring-summary --range week
pst pstdio.cloud-control deployed monitoring-counts
pst pstdio.cloud-control deployed monitoring-compute-cost
pst pstdio.cloud-control deployed monitoring-workspaces --state failed
pst pstdio.cloud-control deployed monitoring-workspace --machine-id <workspace-id>
```

## Tests and demos

Sign in to a deployment with workspace jobs enabled. Cloud Control uses that account by default. See the [remote tests and previews guide](remote-testing.md) for access and operator setup. Use the bundled `create-cloud-preview-template` skill to configure a web project, then choose **Run preview** at the top of the workspace view. Agents can use `launch-cloud-demo` to verify the app and `run-cloud-tests` for automated checks.

```sh
pst pstdio.cloud-control status
pst pstdio.cloud-control run --path /absolute/repository --wait false
pst pstdio.cloud-control preview run --path /absolute/repository
```

Each signed-in test or preview starts a disposable workspace. Manage either template in `.pstdio/cloud.json` or with `templates job-save`, `templates job-list` and `templates job-remove`. Save the run ID and full log path. Do not stop another agent's workspaces.

### Link a preview

Agents can link a running preview to a ticket, session or other resource. Pass the URL that `preview open` returns:

```sh
pst pstdio.cloud-control preview link --url '<preview URL>' --name 'Sign-in demo' --from '<ResourceRef JSON>'
```

Without `--from`, the command links the calling session. The link opens the app in your browser, like a GitHub pull request link. The URL grants no access: each viewer signs in and needs access to the preview. After its deadline, the link keeps its name and no longer opens. A list that is already open catches up within 30 seconds. If the preview is stopped early, the link still opens a page that says it is unavailable.

URLs from the **Preview URL helper** can contain a login token, so they cannot be linked.

The default project composition includes the preview opener. Projects with custom `resourceOpeners` can copy the `pstdio.cloud-control` entry from the [default project composition](https://github.com/pufflyai/prompt-studio/blob/main/packages/pst-api/files/default-project-composition.json).

## Optional preview URL helper for manual controllers

Preview ingress is managed by the deployment operator. For deployments that use a local helper, provision it on the host and set **Preview URL helper** in Cloud Control settings. This device setting is shared across local projects. The helper is a TypeScript executable run with Bun. It accepts one workspace ID and prints JSON with `url` and `expiresAt`.

The helper must verify the selected workspace, return HTTPS URLs with bounded access, support the app's extension assets, and expire sessions with the workspace. Keep its ingress configuration and credentials outside the repository. Only operator deployments with host-managed previews require this helper. Bridge capacity varies by deployment; coordinate before replacing an active preview target.

Use **Open app preview** from a ready preview machine, or:

```sh
pst pstdio.cloud-control preview open --workspace-id <workspace-id>
```

Login links are private task output. Keep them out of commits and public PR text.

## Workspace deployment

A workspace deployment page has **Monitoring**, **Machines**, **Templates**, **PSX extensions**, and **Users** tabs. The tables read workspace data through the configured connection. The Machines tab shows state, creation time, reason, and template, with State available in **Filter**. Use **Launch workspace** to choose a published template. **Shut down** stops the workspace and anything running inside it; the action runs in the background. Opening a machine shows its test output, controller logs, and monitoring detail.

## Local controllers

Local instances require Docker and a PocketCoder executable. Supply its absolute path, install it on PATH, or build it in a separate PocketCoder checkout. Prompt Studio does not provide that repository's build command.

The **PocketCoder machine** workspace type manages the machine lifecycle.
**Connect to agent** opens Codex on the machine’s relay workspace. The machine’s
device must be online, and its metadata must include `pstdio.device_id` and
`pstdio.workspace_id`. Sessions keeps the conversation history saved to Prompt Studio. Use a
relay-connected Codex session to continue working on the machine.

Local instance state lives in the host's private data directory. Runtime owner keys expire after one day and stay outside project files. Build a local Prompt Studio/Codex template with:

```sh
bun extensions/cloud-control/src/codex-template/prepare.ts /absolute/pocketcoder-checkout
```

## Validate

```sh
bun run --cwd extensions/cloud-control typecheck
pst extensions check ./extensions/cloud-control
```

Cloud smoke runs verify test collection, automatic shutdown, and runnable previews. Controller-specific Docker conformance tests belong in the PocketCoder repository.

## Diagnose a failed workspace

Run `pst logs --path` to locate the host JSONL log. Filter for the Cloud Control extension ID. Failed and rejected commands record the command, invocation and project IDs. Controller failures include a numeric HTTP status. Recognized setup and preview failures include a fixed cause such as `shallow_repository` or `preview_helper_failed`, even before a run exists. Failed test collection results also identify the run, workspace, exit status and whether a runner log was available. Use `pst pstdio.cloud-control runs show --run-id <id>` for the saved outcome and output.

For a workspace that stays queued or provisioning, inspect the controller timeline and the scheduler and autoscaler events for its Pod. On GKE, search Logs Explorer for the cluster and workspace ID. Check the autoscaling maximum on the node pool selected by the admitted Pod. Test and preview templates may select a dedicated pool. Count simultaneous ready workspaces when verifying capacity.
