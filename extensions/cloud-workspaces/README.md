# Cloud Control

Manage workspace deployments, run repository checks, and open app previews. Install this user-scoped extension from source.

## Install

From the Prompt Studio checkout:

```sh
pst extensions add ./extensions/cloud-workspaces --name cloud-control
```

## Connect a deployment

Sign in through **Settings → Cloud** or run `pst login`. The default deployment is `https://base.prompt.studio`. To connect to a self-hosted deployment, save its HTTPS origin in Cloud settings and sign in there. Confirming a switch signs out the previous account on this device and keeps local copies.

Run `pst pstdio.cloud-control deployed read` to check the selected deployment and its workspace templates. To see the current devices, open **Your devices** and select **Refresh**. Relay monitoring requires an operator-provided reader and the matching deployment ID. Check runner availability separately with `pst pstdio.cloud-control status`.

Cloud Control uses the extension ID `pstdio.cloud-control`. Previous installations keep their own settings, connections, templates and run history. Finish active runs there before disabling an old installation. Configure any operator connections in Cloud Control using the host's connection settings.

## Browse cloud workspaces

Open **Cloud Control** to see every connected workspace: the deployed controller and any local PocketCoder instances. Open a row to reach its workspace deployment page. A deployed workspace has **Monitoring**, **Machines**, and **Templates** tabs. The Machines tab filters by one state, reason, or template at a time and can launch or shut down a workspace. Shut down is also available from a workspace page's tab menu.

## Workspace Monitoring

Open a workspace deployment and select **Monitoring**. Activity data requires a controller that exposes the workspace activity endpoint. The overview covers the last hour, 24 hours, or seven days. The monitoring panel shows running and peak counts, ready time, estimated cost, and the activity chart. The template bars show how many workspaces are running now for each template, across its versions. The machine list lives in the **Machines** tab.

**Active cluster nodes** counts all Kubernetes nodes with the Ready condition in the selected deployment’s cluster. The **Running nodes** chart plots those counts for the selected time range and leaves gaps where no readings are available. Both use the read-only Relay monitoring connection. The GKE support chart collects this metric automatically. For other deployments, the Prometheus backend must collect the kube-state-metrics `kube_node_status_condition` series with the environment label reported by the monitoring gateway. The count is unavailable when the connection or metric is missing.

Set **Default workspace hourly rate (USD)** in the extension settings to apply one rate across the controller. To enter different rates on controllers that report activity by template, use **Workspace hourly rates (USD)**. Enter a JSON object with template names and USD per ready hour, for example `{"app-preview": 0.22, "test-runner": 0.55}`. A rate applies to every version of that template and to retained activity. The estimate covers ready time. The dashboard labels unpriced usage and shows a partial subtotal when some rates are missing. Aggregate estimates with different template rates require activity by template.

Read the same data through the CLI:

```sh
pst pstdio.cloud-control deployed monitoring-summary --range week
pst pstdio.cloud-control deployed monitoring-active-nodes --range week
pst pstdio.cloud-control deployed monitoring-workspaces --state failed
pst pstdio.cloud-control deployed monitoring-workspace --machine-id <workspace-id>
```

## Tests and demos

Sign in to a deployment with an approved runner. Cloud Control uses that account by default. See the [remote tests and previews guide](remote-testing.md) for access and operator setup. The bundled `run-cloud-tests` and `launch-cloud-demo` skills cover branch selection, commands, logs, and cleanup.

```sh
pst pstdio.cloud-control status
pst pstdio.cloud-control run --path /absolute/repository --command "bun install --frozen-lockfile && bun run test" --wait false
pst pstdio.cloud-control preview run --path /absolute/prompt-studio
```

Each test run starts an isolated workspace by default and stops it after its result is collected. A kept workspace can be selected explicitly within the project that created it. Save the run ID and full log path. Do not stop another agent's workspaces.

## Preview URL helper

Preview ingress is managed by the deployment operator. For deployments that use a local helper, provision it on the host and set **Preview URL helper** in Cloud Control settings. This device setting is shared across local projects. The helper is a TypeScript executable run with Bun. It accepts one workspace ID and prints JSON with `url` and `expiresAt`.

The helper must verify the selected workspace, return HTTPS URLs with bounded access, support the app's extension assets, and expire sessions with the workspace. Keep its ingress configuration and credentials outside the repository. Only operator deployments with host-managed previews require this helper. Bridge capacity varies by deployment; coordinate before replacing an active preview target.

Use **Open app preview** from a ready preview machine, or:

```sh
pst pstdio.cloud-control preview open --workspace-id <workspace-id>
```

Login links are private task output. Keep them out of commits and public PR text.

## Workspace deployment

A workspace deployment page has **Monitoring**, **Machines**, and **Templates** tabs. The tables read workspace data through the configured connection. The Machines tab shows state, creation time, reason, and template, with single-select filters for each. Use **Launch workspace** to choose a published template. **Shut down** stops the workspace and anything running inside it; the action runs in the background. Opening a machine shows its test output, controller logs, and monitoring detail.

## Local controllers

Local instances require Docker and a PocketCoder executable. Supply its absolute path, install it on PATH, or build it in a separate PocketCoder checkout. Prompt Studio does not provide that repository's build command.

Local instance state lives in the host's private data directory. Runtime owner keys expire after one day and stay outside project files. Build a local Prompt Studio/Codex template with:

```sh
bun extensions/cloud-workspaces/src/codex-template/prepare.ts /absolute/pocketcoder-checkout
```

## Validate

```sh
bun run --cwd extensions/cloud-workspaces typecheck
pst extensions check ./extensions/cloud-workspaces
```

Cloud smoke runs verify test collection, automatic shutdown, and runnable previews. Controller-specific Docker conformance tests belong in the PocketCoder repository.

## Diagnose a failed workspace

Run `pst logs --path` to locate the host JSONL log. Filter for the Cloud Control extension ID. Failed and rejected commands record the command, invocation and project IDs. Controller failures include a numeric HTTP status. Recognized setup and preview failures include a fixed cause such as `shallow_repository` or `preview_helper_failed`, even before a run exists. Failed test collection results also identify the run, workspace, exit status and whether a runner log was available. Use `pst pstdio.cloud-control runs show --run-id <id>` for the saved outcome and output.

For a workspace that stays queued or provisioning, inspect the controller timeline and the scheduler and autoscaler events for its Pod. On GKE, search Logs Explorer for the cluster and workspace ID. Check the autoscaling maximum on the node pool selected by the admitted Pod. Test and preview templates may select a dedicated pool. Count simultaneous ready workspaces when verifying capacity.
