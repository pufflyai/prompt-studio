# Cloud Workspaces

Manage deployed PocketCoder workspaces, local controller instances, logs, previews, and activity. This extension uses user scope. Its source is published for review, but it stays outside the downloadable catalog and extension releases.

## Install

From the Prompt Studio checkout:

```sh
pst extensions add ./extensions/cloud-workspaces --name cloud-workspaces --force
pst extensions add ./extensions/remote-testing --name remote-testing --force
```

The Remote Testing companion provides source upload, cloud execution, result collection, and the agent commands used by the bundled skills. Both packages require host support for global connections.

## Connect a deployment

Open **Cloud Workspaces** in extension settings and configure **Deployed PocketCoder controller**. This connection is shared by projects that enable Cloud Workspaces on this device.

For Kaset, use a PocketCoder CLI build that includes `pcd auth login`:

```sh
pcd auth login https://workspaces.kaset.dev
```

Set **Endpoint** to `https://workspaces.kaset.dev` and paste the `sessionToken` from `~/.config/pocketcoder/device.json` into **Credential**. Select **Connect** (or **Reconnect**) and then **Check**. Open **Cloud Workspaces**. The Kaset service renews the short-lived PocketCoder key as needed. A device session expires after 30 days of inactivity. `pcd auth logout` revokes the same session if you use it in both clients.

If the session expires or is revoked, run `pcd auth logout`, sign in again, and paste the new token into the same connection. To keep the extension session separate from your CLI session, use the same `POCKETCODER_CREDENTIAL_FILE` for its logout and login:

```sh
POCKETCODER_CREDENTIAL_FILE="$HOME/.config/pocketcoder/kaset-extension.json" pcd auth logout
POCKETCODER_CREDENTIAL_FILE="$HOME/.config/pocketcoder/kaset-extension.json" pcd auth login https://workspaces.kaset.dev
```

Use the `sessionToken` from that file when connecting the extension. For a direct PocketCoder deployment, enter the controller URL and its scoped API key.

Use `templates:read`, `workspaces:read`, `conversations:read`, and `logs:read` to browse the deployment. Add `workspaces:create` and `workspaces:cancel` to launch and stop workspaces. Limit keys to the required template families. The controller decides which machines and templates the principal may see.

Deployment endpoints and credentials belong in host-managed connection settings. Keep Google authentication, provider credentials, operator helpers, and deployment configuration outside the repository. Shared packages contain source and dependency manifests. Workspace credentials must be scoped to that workspace and expire with it.

## Browse cloud workspaces

Open **Cloud Workspaces** to see every connected workspace: the deployed controller and any local PocketCoder instances. Open a row to reach its workspace deployment page. A deployed workspace has **Monitoring**, **Machines**, and **Templates** tabs. The Machines tab filters by one state, reason, or template at a time and can launch or shut down a workspace. Shut down is also available from a workspace page's tab menu.

## Workspace Monitoring

Open a workspace deployment and select **Monitoring**. Activity data requires a controller that exposes the workspace activity endpoint. The overview covers the last hour, 24 hours, or seven days. The monitoring panel shows running and peak counts, ready time, estimated cost, and the activity chart. The machine list lives in the **Machines** tab.

Set **Default workspace hourly rate (USD)** in the extension settings to apply one rate across the controller. To enter different rates on controllers that report activity by template, use **Workspace hourly rates (USD)**. Enter a JSON object with template names and USD per ready hour, for example `{"app-preview": 0.22, "test-runner": 0.55}`. A rate applies to every version of that template and to retained activity. The estimate covers ready time. The dashboard labels unpriced usage and shows a partial subtotal when some rates are missing. Aggregate estimates with different template rates require activity by template.

Read the same data through the CLI:

```sh
pst pocketcoder.pocketcoder deployed monitoring-summary --range week
pst pocketcoder.pocketcoder deployed monitoring-workspaces --state failed
pst pocketcoder.pocketcoder deployed monitoring-workspace --machine-id <workspace-id>
```

## Tests and demos

The bundled `run-cloud-tests` and `launch-cloud-demo` skills explain branch selection, explicit commands, full logs, source revisions, expiring links, and cleanup. Configure the companion's global runner and template-publisher connections, approved runtime templates, storage bucket, and URL signer. Run:

```sh
pst pocketcoder.remote-testing status
pst pocketcoder.remote-testing run --path /absolute/repository --command "bun install --frozen-lockfile && bun run test" --wait false
pst pocketcoder.remote-testing preview run --path /absolute/prompt-studio
```

Each test run starts an isolated workspace by default and stops it after its result is collected. A kept workspace can be selected explicitly within the project that created it. Save the run ID and full log path. Do not stop another agent's workspaces.

## Preview URL helper

Preview ingress is managed by the deployment operator. Provision an operator helper on the host, then set **Preview URL helper** in both Cloud Workspaces and Remote Testing settings. This device setting is shared across local projects. The helper is a TypeScript executable run with Bun. It accepts one workspace ID and prints JSON with `url` and `expiresAt`.

The helper must verify the selected workspace, return HTTPS URLs with bounded access, support the app's extension assets, and expire sessions with the workspace. Keep its ingress configuration and credentials outside the repository. The preview launcher checks for a configured helper before allocating a machine. Bridge capacity varies by deployment; coordinate before replacing an active preview target.

Use **Open app preview** from a ready preview machine, or:

```sh
pst pocketcoder.remote-testing preview open --workspace-id <workspace-id>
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

Run `pst logs --path` to locate the host JSONL log. Filter for the extension IDs `pocketcoder.pocketcoder` and `pocketcoder.remote-testing`. Failed and rejected commands record the command, invocation and project IDs. Controller failures include a numeric HTTP status. Recognized setup and preview failures include a fixed cause such as `shallow_repository` or `preview_helper_failed`, even before a run exists. Failed test collection results also identify the run, workspace, exit status and whether a runner log was available. Use `pst pocketcoder.remote-testing runs show --run-id <id>` for the saved outcome and output.

For a workspace that stays queued or provisioning, inspect the controller timeline and the scheduler and autoscaler events for its Pod. On GKE, search Logs Explorer for the cluster and workspace ID. Check the autoscaling maximum on the node pool selected by the admitted Pod. Test and preview templates may select a dedicated pool. Count simultaneous ready workspaces when verifying capacity.
