# Prompt Studio Cloud Helm chart

The chart packages Account Manager, Relay, a workspace API and the upstream
PocketCoder controller. It can also carry the hosted extension registry for a
deployment that already serves `/psx`. Use a separate namespace for each release
because PocketCoder uses fixed Service names within its namespace. For deployment, use the
[GKE or DigitalOcean Terraform setup](../terraform/README.md).

## Prepare a cluster

- Supply an HTTPS Gateway API listener and a certificate for the deployment
  hostname. The Gateway implementation must support HTTPRoute path rewrites and
  WebSockets. The chart routes `/accounts`, `/relay`, and `/workspaces` on that
  hostname and optionally `/psx`. It keeps the PocketCoder API on an internal
  Service, callable by the workspace gateway.
- Give Account Manager, Relay and PocketCoder their own PostgreSQL databases
  and credentials. Configure TLS and backups on the database server. For an
  existing hosted registry, retain its separate database and object bucket.
- Supply private S3-compatible storage, workspace block storage, approved
  templates and a sandbox runtime. Configure the workspace namespace and node
  pool separately from the service pods. Provider infrastructure sets the
  workspace node limit. Supply the ingress peer policy that matches your
  Gateway’s data plane and configure egress rules for your storage and OAuth
  endpoints. On GKE Gateway, set `gateway.gkeHealthChecks` and include the
  load balancer health probes in the ingress peer policy.
- Register the OAuth callback for each configured provider (Google, Microsoft or GitHub)
  under the exact Accounts path
  the client uses. For example, register
  `https://cloud.example.org/accounts/api/auth/callback/google`.

## Provide the image digests and Secrets

Set `manager.image`, `relay.image`, and `workspaces.image` to digest-pinned images.
The `workspaces.image` uses the Account Manager image from the same release and
runs its workspace API entry point as a separate Deployment.
Set `pocketcoder.image.repository` and `pocketcoder.image.digest` to the
controller image built from `f185eb5f8f119ef4b9afb9a2878f75dab1a6f4c5`. This revision
supports scoped sandbox frames and grants that last until the workspace deadline.
Deploy it before running previews from this revision. Older controllers cannot
serve extension frames. Roll back the preview checkout first if needed. Deploy this
controller before updating the Workspaces API. Older controllers reject the
new grant lifetime field. When rolling back, restore the previous Workspaces
API before the previous controller. Build `deploy/image/server.Dockerfile` from that
revision and use its published digest.
Set `imagePullSecrets` when the registry requires authentication. The published
Account Manager and Relay images run in the same form as the portable Compose
release.

| Service | Runtime Secret | Migration Secret |
| --- | --- | --- |
| Account Manager | `DATABASE_URL`, `BETTER_AUTH_SECRET`, configured provider credentials, and managed-package storage inputs if used | `DATABASE_URL` using the migration owner and optional `DATABASE_CA_CERT` |
| Relay | `DATABASE_URL`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `RELAY_ACCESS_TRUST` | `DATABASE_URL` using the migration owner and optional `DATABASE_CA_CERT` |
| Workspaces | `WORKSPACES_CONTROLLER_OPERATOR_TOKEN` and optional `WORKSPACES_TEMPLATES` (manual launch names, required only without workspace jobs) | — |
| PSX when enabled | Retain the registry's database, storage and authentication inputs | `DATABASE_URL` using the migration owner and optional `DATABASE_CA_CERT` |
| PocketCoder | See the upstream chart's `store.database.urlSecret` and `keys.secretName` | Configured by the upstream subchart |

For signed-in previews, put the same dedicated random bearer credential
(`WORKSPACES_PREVIEW_SERVICE_TOKEN`, at least 32 characters) in the Account
Manager and Workspaces runtime Secrets. Keep it separate from controller and
signing credentials. Apply the manager migration and update Account Manager
before Workspaces. Missing or mismatched credentials prevent new previews and
delay pending revocations. Keep the worker credential configured until all
previews expire, including when disabling new previews. Drain old previews
before upgrading because earlier versions did not record their issuing keys.

To verify cookie revocation before deployment, install dependencies in the
pinned PocketCoder checkout with `bun install --frozen-lockfile`. From
`services/account-manager`, run the following against a disposable PostgreSQL
test instance with permission to create roles and databases. The external
fixture starts a controller and supervisor on loopback. Without the checkout,
the isolated integration suite exercises delivery with a controller fixture.

```sh
POCKETCODER_SRC=/absolute/path/to/pocketcoder MANAGER_TEST_ADMIN_URL="$TEST_DATABASE_URL" \
  bun --no-env-file test ./src/preview-revocation.p1.integration.ts
```

Bootstrap a non-owner PocketCoder principal for the Workspace API with
`principals:admin`, `keys:read`, `keys:write`, `templates:read`, `workspaces:create`,
`workspaces:read`, `workspaces:cancel`, `logs:read`, `conversations:read`,
and `previews:open`. Grant the template families the controller uses for
Cloud Workspaces. After a restore, Workspaces uses `keys:read` to find and
revoke preview-only keys issued before recovery for the restored accounts,
including keys created after the backup. Keep the manager issuer URL stable
and clocks synchronized across services. PocketCoder can issue the key through `principals.config`.
The default controller RBAC writes Secrets in the workspace namespace. To
write the token directly into the Workspace API Secret in the release
namespace, precreate that Secret and grant the controller service account
`get` and `patch` for its exact name with a Role and RoleBinding in the release
namespace. An operator can also provision and rotate the key separately.
Restart the Workspace API pods during the configured key overlap so they read
the updated Secret before the controller revokes the old key.

Use `manager`, `relay` and `psx` as the respective runtime database roles. The
migration hooks grant each role access to its own database. Create the Secrets
and provision storage before installing. Provide `DATABASE_CA_CERT` in runtime
Secrets when the database requires a custom CA. Where configured, the
project-deletion credential must match between Account Manager and Relay.

For a new deployment, bootstrap the Account Manager signing keys in its
database and supply the public JWKS, issuer and relay audience in
`RELAY_ACCESS_TRUST`. Preserve the existing trust document and key database on
a migration. See the [portable deployment guide](../../documentation/guides/development/0012-portable-cloud-deployment.md).

## Public HTTPS

For DOKS Gateway API, set `service.beta.kubernetes.io/do-loadbalancer-type` to
`REGIONAL` in the Gateway infrastructure annotations to use the dual-stack
HTTP load balancer. Publish both address records and test them independently.
Use a separate registrable domain for workspace content. Set
`WORKSPACES_PREVIEW_VIEW_ORIGIN` only after configuring the controller’s
`POCKETCODER_PUBLIC_VIEWS` with that view origin, the Cloud API origin, and the
trusted ingress and workspace gateway peers. Keep the controller’s API service
internal and publish the view traffic through the separate view ingress. The
controller mints one-use invitations with a grant limited to the account,
requested preview, and current authorization lifetime.

## Enable workspace creation

Configure [project tests and previews](../terraform/README.md#project-tests-and-previews)
in the Terraform release. Terraform supplies runtime limits, permissions and
admission reservations. Users manage their project templates. Keep the existing wildcard view ingress and
supply the transfer Secret in the application namespace.

Workspace creation starts disabled. Provision a separate workspace namespace,
label its worker pool, and configure a controller launch policy that reserves
capacity and spend before a workspace starts. Supply its URL and token Secret
under `pocketcoder.launchPolicy`, select only the workspace nodes in
`pocketcoder.workspace.nodeSelector`. Deploy and verify the controller policy
before enabling `workspaces.allowLaunch` in a separate upgrade. Keep creation
closed during a controller move or rollback. The gateway also checks that the
live controller reports healthy policy reconciliation before forwarding a launch.
List and stop stay available while creation is disabled.

## Signed-in Cloud monitoring

Cloud Control uses the selected deployment's Workspaces gateway to read metrics and redacted Relay diagnostics. Set `workspaces.monitoringSecret` to a separate operator-owned Secret with a `config.json` key. Keep it separate from the Workspaces runtime Secret, which the controller can rotate.

```json
{
  "origin": "http://pstdio-cloud-monitor:8080",
  "readerToken": "<the monitoring gateway's reader token>",
  "accounts": ["<approved Cloud operator account ID>"]
}
```

The monitoring gateway's configured Manager origin must match the Workspaces gateway's public Accounts API origin. Use a separate telemetry backend or backend tenant for each deployment, including when reusing an existing collector. Deployments can share an environment label such as `production`. Roll the Workspaces deployment after changing its monitoring Secret to load the new settings. Cloud Control uses the operator's regular Cloud sign-in.

To enable the [Users tab](../../extensions/cloud-control/README.md#deployment-directories), set `WORKSPACE_USER_DIRECTORY_ACCOUNTS` in the Manager runtime Secret to a comma-separated list of approved account IDs. Cloud Control requires both this permission and gateway monitoring access. Remove the ID from the Manager list and roll Manager to revoke directory access.

For GKE, the support release scrapes Kubernetes node readiness, the Account Manager count, and the PSX catalog directly. Configure the Relay runtime with `METRICS_WRITE_URL=http://pstdio-cloud-monitor:8080/write/metrics` and `LOGS_WRITE_URL=http://pstdio-cloud-monitor:8080/write/logs` and their separate `METRICS_WRITE_TOKEN` and `LOGS_WRITE_TOKEN`. Use `RELAY_METRICS_TARGET=127.0.0.1:9464`, `MANAGER_METRICS_TARGET=pstdio-cloud-manager-metrics:9464`, and `DEPLOYMENT_METRICS_SCRAPED_BY_PROMETHEUS=true` so Alloy skips the catalog and duplicate account count. Manager and Relay need the same `MONITORING_ENVIRONMENT` as the gateway and a metrics listener on port 9464. Send Relay OTLP logs to `http://127.0.0.1:4318/v1/logs` and Account Manager OTLP logs to `http://pstdio-cloud-relay-telemetry:4318/v1/logs` through `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`.

On the selected deployment, verify `pst pstdio.cloud-control relay connection-check`, then check `pst pstdio.cloud-control relay status` for a fresh Relay `failures` or `cleanup` observation. Verify both totals with `pst pstdio.cloud-control deployed monitoring-counts` and node history with `pst pstdio.cloud-control deployed monitoring-active-nodes --range hour`.

### GKE Relay workers

Set `support.monitoring.workers` in the GKE Terraform module when both workers are ready. Omit it if another collector already supplies them. The monitoring image must include `observer-main.js` and `probe-main.js` from the [Relay runtime](../relay/Dockerfile). Supply two distinct Secret names in the release namespace. Keep the files and all identities out of Terraform, Helm values and logs.

| Terraform field | Secret key | Contents |
| --- | --- | --- |
| `observer_secret` | `observer.json` | Use a [read-only Relay login](../monitoring/readonly-role.sql) through `pstdio-cloud-sql:5432`. Include the dedicated canary account under alias `monitoring`, its quota and the cleanup grace period. |
| `probe_secret` | `probe.json` | Use the same dedicated account, its own workbench and two independently enrolled devices. Set the checkpoint directory to `/checkpoint`. Use HTTPS for Manager, Relay and the monitoring query gateway. |

Follow the [worker configuration and write budget](../../documentation/guides/development/0022-relay-monitoring.md#encrypted-canary-and-external-watchdog). Set both environments to match the gateway. The probe reads the observer's quota sample before writing. Missing or stale data suspends writes. Never substitute a personal account or a service database owner. Rotate the file references together when changing accounts.

The release runs one worker StatefulSet on the system pool. Prometheus scrapes its two private listeners every 30 seconds. Allow for a retained 1 GiB checkpoint volume and the canary's metered traffic. Preserve the checkpoint across restarts and rollbacks. Reuse it only with the same canary. Stop the old probe before moving it. Verify the observer every 15 minutes and the probe every 5 minutes. The GKE deployment has no App Platform resource feed. The Relay and workspace gateway updates provide process CPU and resident memory from the private metrics listener. Backup health requires actual backup and restore evidence.

### Verify the deployed readings

Use the installed Cloud Control extension in LOCAL mode. After two scrapes and a complete probe cycle, record UTC time and deployed image digests. Independently collect these values in the same interval. Repeat if inventory or counts change during verification.

- Set `EXPECTED_MANAGER_ORIGIN` to the exact public Accounts API base including `/accounts`. Set `EXPECTED_READY_NODES` to the number of Kubernetes nodes with a true Ready condition across the cluster.
- Set `EXPECTED_INSTANCES` to the VM count in only the configured GKE system and workspace pools. For `EXPECTED_MONTHLY_USD`, sum the [supported hourly rates](../../extensions/cloud-control/src/gcp-e2-prices.ts) by region and machine shape at the start of each observed UTC hour this month, up to 30 days back. Weight the current hour by its elapsed fraction. Multiply the time-weighted average hourly cost by the hours in this calendar month. Use current inventory if no historical hours are available. Check the [pricing rules](../../extensions/cloud-control/src/gcp-compute-cost.ts). Missing inventory and unpriced VMs must keep cost unavailable.
- Set `EXPECTED_EXTENSIONS` from a read-only PSX query, `SELECT count(DISTINCT extension_id) FROM extension_releases WHERE NOT withdrawn AND version !~ '-'`. Set `EXPECTED_ACCOUNTS` from Manager, `SELECT count(*) FROM manager_accounts WHERE "ownerIssuer" IS NOT NULL`.

Export those six values and run the [deployed check](../../extensions/cloud-control/operator/production-monitoring.ts) from the repository root with an approved operator signed in. Run the second command separately with an ordinary signed-in account on the same deployment.

```sh
bun extensions/cloud-control/operator/production-monitoring.ts
bun extensions/cloud-control/operator/production-monitoring.ts --viewer
```

The check compares both ranges, four heartbeat ages, chart queries and timestamped checks. A reported incident is still a reading. Investigate critical checks and any missing samples. An empty successful error query can mean no failures were recorded. Refresh Monitoring, switch from the last hour to the past week and inspect the five panels, health history, latency and failures. Save only redacted screenshots and aggregate results. An unavailable backend does not prove access denial.

## Package and render

```sh
infra/helm/package-cloud.sh ./dist
helm lint ./dist/prompt-studio-cloud-0.1.0.tgz -f cloud-values.yaml
helm template cloud ./dist/prompt-studio-cloud-0.1.0.tgz -n prompt-studio -f cloud-values.yaml
```

The packaging step fetches the pinned public PocketCoder source and bundles
its Helm chart. The target cluster installs the resulting archive without
fetching another Helm repository.

Pass the chart archive and values to the Terraform release input. Migration Jobs
complete before the application deployments update. Restore and verify a copy of
the state before deploying a schema change. Before routing users, verify actual
OAuth sign-in, relay sync on two devices, and workspace launch and shutdown. A
successful process health probe alone establishes only that its listener is up.

## Check the workspace budget before uploading a project

For deployments using the shared admission ledger, give the Workspaces gateway
a separate read-only PostgreSQL login. Grant it database connection access and
only these columns. Keep the admission writer and its token in the sidecar.

```sql
GRANT USAGE ON SCHEMA pstdio_workspace_budget TO pstdio_workspace_reader;
GRANT SELECT (reserved_until, released_at) ON pstdio_workspace_budget.reservations TO pstdio_workspace_reader;
GRANT SELECT (month, fixed_cents) ON pstdio_workspace_budget.months TO pstdio_workspace_reader;
GRANT SELECT (month, cents) ON pstdio_workspace_budget.charges TO pstdio_workspace_reader;
```

Set `WORKSPACES_BUDGET_READER_URL` in the Workspaces runtime Secret. For
workspace jobs the chart copies `WORKSPACE_JOB_RESERVATIONS` and
`WORKSPACE_MONTHLY_BUDGET_CENTS` from the admission sidecar to the gateway.
Roll out the image and chart together. Without a reader, the controller
alone checks the budget. A configured job reader needs a valid monthly
budget, a job reservation and read access to the ledger.

Run `pst pstdio.cloud-control status` before a test or preview. An overdue
reservation requires [verified cleanup](../../documentation/lessons-learned/0037-cloud-workspace-results-and-cleanup.md).
For a missing or exhausted month, check the funding and retained charges for
each UTC month the job touches. A stopped job still counts. Only the budget
owner can approve additional funding. Check again after correction. The
controller still decides admission atomically, so a concurrent launch can take
the last slot or funds after the gateway check.

## DigitalOcean admission policy

Keep staging and production controllers on the same budget database. Apply
`workspace-budget.sql` once with the database owner. Give the controller
sidecars a dedicated login role such as `pstdio_workspace_admission`. Grant
only the capabilities below. Use separate controller tokens and deployment
IDs.

```sql
GRANT USAGE ON SCHEMA pstdio_workspace_budget TO pstdio_workspace_admission;
GRANT SELECT ON ALL TABLES IN SCHEMA pstdio_workspace_budget TO pstdio_workspace_admission;
GRANT INSERT ON pstdio_workspace_budget.reservations, pstdio_workspace_budget.charges TO pstdio_workspace_admission;
GRANT UPDATE (released_at) ON pstdio_workspace_budget.reservations TO pstdio_workspace_admission;
```

Seed each UTC month with the maximum fixed footprint, committed spend outside the ledger, and metering
headroom in `pstdio_workspace_budget.months.fixed_cents`. Pre-fund the next
month so valid work can span the month boundary.

Use the [DOKS budget values](doks-budget.values.example.yaml) with the pinned
Account Manager image. Populate the configuration Secret with the unique
`deployment`, exact workspace `namespace`, and an approved `templates` map.
Each template entry declares its upper bound in `minutes` and `cents`. Include
runtime, boot, node scale-down, storage, transfer and applicable taxes in the
reservation calculation. Keep warm capacity outside the dynamic worker pools
unless its maximum cost is already included in the monthly fixed allocation.

Before upgrading, set `WORKSPACE_MONTHLY_BUDGET_CENTS` in the
`workspace-admission` sidecar's `env` list to a quoted positive integer in
cents. There is no default. Use the same value for every deployment that
shares the ledger. Pause launches while changing the value across deployments.

The admission transaction reserves the full amount in each UTC month the
workspace touches. Changing the ceiling keeps all recorded charges and
requires no ledger reset. The separate limits on fixed allocations and
individual reservations still apply.
An unconfigured month or an overdue unresolved reservation closes admission.
Terminal workspaces free their slot after the controller supplies termination
evidence. The full charge remains reserved against that month's allowance.
Configure each provider's workspace pools to total at most 12 nodes. The
controller also limits active workspaces to 12 across its template families.

Before enabling public launch, verify template lifetimes, pool limits,
scale-down and bounds on every billable resource on both deployments. The
ledger controls amounts admitted under those bounds. Provider alerts and the
ledger do not change provider billing or remove orphaned infrastructure.

### Diagnose queued launches with idle nodes

Check `pst pstdio.cloud-control status` and the logs for both Workspaces and
`workspace-admission`. A full pool returns `active-capacity` and stays queued.
A missing or exhausted budget or overdue reservation blocks new jobs. The
gateway reports the reason before upload when its reader is configured.
If the controller denies a submitted job, Cloud Control reports the denial
and requests cleanup.

Gateway warnings identify the deployment by the public account manager
hostname. Sidecar warnings use the configured deployment ID. Alert on either
of these structured events even when no workspaces are running.

- `workspace.budget_exhausted` means the shared `remainingCents` for the
  reported UTC `month` is below the template's `requiredCents`. Wait for the
  next funded month or obtain explicit approval for a budget change.
- `workspace.budget_unfunded` means the month has no allocation. Check the
  next month too when a reservation spans midnight on the last day.

Each admission process logs the first refusal and repeats it at most once
per minute per template while the event and month stay the same. A failed
or canceled workspace keeps its full charge if admitted, even if it never
became ready. A request that never passed admission adds no charge. Check
all deployments together. Do not delete charges or release slots to reclaim
monthly budget.

### Recover unresolved reservations

The pinned controller can report a terminal failure with launch attempts and no
provider reference, even if its driver proved that submission never began. Its
reconciliation payload cannot distinguish that case from an unknown submission.
Keep the reservation until the controller provides durable proof or the deployment
operator fences the controller and records authoritative provider evidence of no
running workload for that exact launch. Release only the matching slot and retain
its monthly charges. Qualify this recovery before opening workspace creation.
