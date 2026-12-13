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
- Register the required Google OAuth callback and any optional Microsoft callback
  under the exact Accounts path
  the client uses. For example, register
  `https://cloud.example.org/accounts/api/auth/callback/google`.

## Provide the image digests and Secrets

Set `manager.image`, `relay.image`, and `workspaces.image` to digest-pinned images.
The `workspaces.image` uses the Account Manager image from the same release and
runs its workspace API entry point as a separate Deployment.
Set `pocketcoder.image.repository` and `pocketcoder.image.digest` to the
controller image built from `a32104968b7a7e44dca7d6eafc0c6f484adf6d2d`. This revision
supports per-account workspace activity and the database schema used by the
legacy hosted controller. Build `deploy/image/server.Dockerfile` from that
revision and use its published digest.
Set `imagePullSecrets` when the registry requires authentication. The published
Account Manager and Relay images run in the same form as the portable Compose
release.

| Service | Runtime Secret | Migration Secret |
| --- | --- | --- |
| Account Manager | `DATABASE_URL`, `BETTER_AUTH_SECRET`, configured provider credentials, and managed-package storage inputs if used | `DATABASE_URL` using the migration owner and optional `DATABASE_CA_CERT` |
| Relay | `DATABASE_URL`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `RELAY_ACCESS_TRUST` | `DATABASE_URL` using the migration owner and optional `DATABASE_CA_CERT` |
| Workspaces | `WORKSPACES_CONTROLLER_OPERATOR_TOKEN` and `WORKSPACES_TEMPLATES` (comma-separated approved template names) | — |
| PSX when enabled | Retain the registry's database, storage and authentication inputs | `DATABASE_URL` using the migration owner and optional `DATABASE_CA_CERT` |
| PocketCoder | See the upstream chart's `store.database.urlSecret` and `keys.secretName` | Configured by the upstream subchart |

Bootstrap a non-owner PocketCoder principal for the Workspace API with
`principals:admin`, `keys:write`, `templates:read`, `workspaces:create`,
`workspaces:read`, `workspaces:cancel`, `logs:read`, `conversations:read`,
and `previews:open`. Grant the template families the controller uses for
Cloud Workspaces. PocketCoder can issue the key through `principals.config`.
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

Workspace creation starts disabled. Provision a separate workspace namespace,
label its worker pool, and configure a controller launch policy that reserves
capacity and spend before a workspace starts. Supply its URL and token Secret
under `pocketcoder.launchPolicy`, select only the workspace nodes in
`pocketcoder.workspace.nodeSelector`. Deploy and verify the controller policy
before enabling `workspaces.allowLaunch` in a separate upgrade. Keep creation
closed during a controller move or rollback. The gateway also checks that the
live controller reports healthy policy reconciliation before forwarding a launch.
List and stop stay available while creation is disabled.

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

A single shared transaction checks the monthly ceiling of 20,000 cents for
both deployments and reserves the full maximum before allowing a workspace.
An unconfigured month or an overdue unresolved reservation closes admission.
Terminal workspaces free their slot after the controller supplies termination
evidence. The full charge remains reserved against that month's allowance.
Configure each provider's workspace pools to total at most 12 nodes. The
controller also limits active workspaces to 12 across its template families.

Before enabling public launch, verify template lifetimes, pool limits,
scale-down and bounds on every billable resource on both deployments. The
ledger controls amounts admitted under those bounds. Provider alerts and the
ledger do not change provider billing or remove orphaned infrastructure.

The pinned controller can report a terminal failure with launch attempts and no
provider reference, even if its driver proved that submission never began. Its
reconciliation payload cannot distinguish that case from an unknown submission.
Keep the reservation until the controller provides durable proof or the deployment
operator fences the controller and records authoritative provider evidence of no
running workload for that exact launch. Release only the matching slot and retain
its monthly charges. Qualify this recovery before opening workspace creation.

## Optional signed-in test runner

Only enable this for a trusted development account. All devices on that account can submit repository commands and read its run logs. Leave `WORKSPACES_RUNNER` absent for ordinary deployments. The public development workspace is separate and cannot run this workload.

1. Provision a dedicated [Docker test pool](../../documentation/guides/development/0024-cloud-test-workspaces.md) and [preview workflow](../../extensions/cloud-workspaces/operator/README.md). Use a separate principal and storage bucket for this account, with no other users or historical runs. The runner must accept the same scoped workflow credential on its controller and Kito routes. Keep runner workloads off application nodes. Include this pool in the shared 12-node maximum. Require live policy reconciliation on the runner controller at `/readyz`. Confirm workload quotas, automatic shutdown, storage expiry and the gateway's HTTPS access to the runner.
2. Publish immutable, equipped versions of `remote-tests-branch` and `prompt-studio-preview-branch` through the operator process. Verify the runner credential can launch only those families. It needs `templates:read` for workflow verification, workspace inventory, launch, cancellation, request submission, receipts, execution cancellation, object signing and preview access. Template administration stays with the operator.
3. Set `WORKSPACES_RUNNER` in the Workspaces runtime Secret. Supply one JSON object with `accountId` (the approved Cloud account), `origin` (the runner's HTTPS origin), `token` (the dedicated workflow credential), `testsVersion` and `previewVersion` (the pinned versions). Keep the object outside Git and Terraform outputs. Never reuse this principal or bucket for another account. The application chart already imports the runtime Secret.
4. Roll out the reviewed gateway image through Terraform. Verify that an ordinary account cannot use the runner, then check status, a short test, log collection, cancellation and an isolated dashboard preview as the approved account. Check that the exact source revision ran and that all owned workspaces shut down. Keep invitation URLs out of shared logs.
5. To pause new execution, disable workspace launches and drain outstanding runs before removing the runner configuration. To remove access immediately, revoke the dedicated workflow credential, stop affected workspaces through the operator and remove the configuration. Restart the gateway after changing its runtime Secret.

The gateway checks the device grant on every call. The runner is dedicated to one account. Signed transfer URLs retain their own expiry after sign-out. Deploy the updated workflow and preview template together. Browser access ends within 60 seconds or at grant expiry, whichever comes first. Reopen through Cloud Control to obtain a new lease.
