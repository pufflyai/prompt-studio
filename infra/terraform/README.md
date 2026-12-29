# Self-host Prompt Studio Cloud with Terraform

Use Terraform to provision GKE or DigitalOcean Kubernetes and install Account Manager, Relay, Workspaces, PocketCoder, and optional PSX. Terraform uses Helm to install and update the application chart. Each deployment supplies its own provider settings, domains, image digests, and secret names.

| Provider | Deployment example | Reusable module |
| --- | --- | --- |
| Google Kubernetes Engine | [GKE example](examples/gke/main.tf) | [GKE module](modules/gke) |
| DigitalOcean Kubernetes | [DigitalOcean example](examples/digitalocean/main.tf) | [DigitalOcean module](modules/digitalocean) |

The GKE module supports an existing Standard cluster or a new Standard cluster in an existing subnet. It provides dedicated service and gVisor workspace pools, private PostgreSQL, a PSX bucket, an image registry, and a static edge address. Its optional support release runs the SQL proxy, Relay object store, monitoring, and HTTPS edge. A new cluster starts with an untainted system node for essential cluster services. An existing cluster must already have capacity for those services. The support release requires GKE 1.36 or later for its pod scheduling policy.

The DigitalOcean module creates the cluster and workspace pool in an existing VPC. Supply an HTTPS Gateway, PostgreSQL, and S3-compatible storage. Both modules cap the workspace pool at 12 nodes.

For deployments with the shared workspace ledger, set `WORKSPACE_MONTHLY_BUDGET_CENTS` in the admission sidecar's Helm values before deploying. Follow the [workspace admission policy](../helm/README.md#digitalocean-admission-policy) for funding and rollout.

## Deploy

1. Choose an example and supply its `platform` inputs in a local `.tfvars` file. Configure a separate Terraform backend for each deployment. Supply provider credentials through the normal provider authentication flow.
2. Run `terraform init`, review the plan, and apply it to create the platform. For GKE, enable the Compute Engine, Kubernetes Engine, Cloud SQL, Service Networking, Artifact Registry, and IAM APIs first. GKE nodes are private. Enable Private Google Access on their subnet and supply Cloud NAT or equivalent outbound access for public registries and OAuth. Grant the node service account the GKE Default Node Service Account role (`roles/container.defaultNodeServiceAccount`).
3. Fetch the new cluster credentials and set `KUBE_CONFIG_PATH` to that cluster's kubeconfig. Use `gcloud container clusters get-credentials --dns-endpoint` for the GKE DNS control plane. Create the databases, runtime credentials, Kubernetes Secrets, and TLS certificates described in the [application chart reference](../helm/README.md). GKE creates the service databases through Terraform. Configure the matching logins and Secrets before the chart runs.
4. From the application source revision you want to run, prepare its chart archive with `infra/helm/package-cloud.sh`. Enter its path, your values files, and the chart source commit in the example's `release` input. Update `source_revision` when you rebuild from a different commit so Terraform detects changes to an archive at the same path. Workspace creation starts closed. Enable it after verifying the workspace isolation, controller admission policy, and, on DigitalOcean, the budget.
5. Review and apply the application plan. Verify sign-in, two-device Relay sync, workspace launch, and workspace shutdown through your public hostname.

### GKE support release

Set the optional `support` input after the cluster is reachable. If using the bundled SQL proxy and Relay object store on a new deployment, apply the support release first with `release` unset. Set `support.application_release` to the name you intend to use for the application. This lets you initialize storage and the service database roles before Terraform runs the application migrations.

Create the following Secrets in the deployment namespace before applying the support release:

- `pstdio-cloud-relay-storage` supplies the RustFS login through `RUSTFS_ACCESS_KEY` and `RUSTFS_SECRET_KEY`. Use a scoped S3 credential in the Relay runtime Secret. After the object service starts, create the Relay bucket through `pstdio-cloud-relay-storage:9000`.
- `pstdio-cloud-monitor` supplies a `gateway.json` key using the [monitoring gateway configuration](../monitoring/README.md). Set `metricsOrigin` to `http://127.0.0.1:9090`, `logsOrigin` to `http://127.0.0.1:3100`, and `alertsOrigin` to `http://127.0.0.1:9093` in that file. Set the monitoring gateway image and probe destination in `support.monitoring`. The support release collects Kubernetes node readiness for Cloud Control through the same monitoring gateway.
- If using the support edge, provide TLS Secrets with `tls.crt` and `tls.key` for its app, preview, and monitoring hostnames. Set their names in `support.edge`.

Connect to the bundled SQL proxy at service `pstdio-cloud-sql:5432` to initialize the PostgreSQL roles. When connecting from a Pod in the release namespace, use `pstdio.cloud/role: database-bootstrap` for SQL and `pstdio.cloud/role: storage-bootstrap` for the object service. Put their connection URLs in the runtime and migration Secrets before applying the application release. Use one GKE platform module per VPC. It owns the network’s private Cloud SQL peering.

On GKE, configure PocketCoder workers to use the module’s workspace node pool and its `pstdio.cloud/pool` taint. Set the runtime class to `gvisor`. When using the support release, use the same worker namespace and Workspaces runtime Secret name in the application values and in the module’s `support` input.

Apply from the same directory and with the same backend for updates. Keep secret contents in the deployment's secret store and pass their Kubernetes names in the values files.

For a fork or a separate hosting repository, pin the Terraform module source and app chart to reviewed revisions of this repository. Keep deployment-specific inputs in the hosting repository.

## Reopening a Cloud preview

The GKE support edge can send a signed-out browser back through Cloud sign-in
when it opens a copied preview address. Deploy Account Manager with migration
0012 before updating the edge. For a preview first opened before the migration,
open its original Cloud link once to register access. Use that link when
inviting someone to a preview. A copied address does not grant access.

Only top-level page navigations with browser fetch metadata can recover.
The edge recognizes a controller session refusal by its JSON 401 without the
framing policy PocketCoder adds to every application response. Verify that
distinction when changing the controller. API calls, embedded frames and
application errors pass through. The browser keeps the page address in tab
storage through sign-in and checks the new cookie before returning. If site
storage or cookies are blocked, allow both and reopen the original link.

To verify a rollout, open a running preview, copy a page URL with a query and
fragment and paste it into a private window. Sign in with the same account.
Check that the full URL returns, a reload stays on the page and a different
account without access sees the account switch option.

## Project tests and previews

Enabling `workspaces.allowLaunch` requires `release.workspace_jobs` in both examples.
The deployment sets the runtime, resource limits, storage, preview origin
and admission budget for the shared controller. Users manage their own
[project templates](../workspace/README.md). Adding a project or changing
its commands, resources or preview port requires no deployment changes.

Build [the job image](../workspace/Dockerfile) from the repository root with
`docker build --platform linux/amd64 -f infra/workspace/Dockerfile -t "$IMAGE" .`
and publish it to the deployment registry. Extend it with the tools a project
needs. Pin the resulting digest in the release. The Workspaces image must
contain both the gateway and the admission server from the same revision.

Inside either example's `release` object, supply this block with deployment values.

```hcl
workspace_jobs = {
  principal           = "workspaces-gateway"
  storage_secret      = "workspace-transfers"
  preview_origin      = "https://views.example.org"
  image               = "registry.example.org/workspace@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  max_cpu             = 4
  max_memory_gib      = 8
  max_disk_gib        = 32
  reservation_minutes = 145
  reservation_cents   = 100
}
```

- Size workers for the limits above plus system overhead and an extra GiB of ephemeral storage per workspace. On DigitalOcean, choose a suitable regional worker slug with `platform.workspace_node_size` and review cost and replacement before applying.
- Replace the example digest and price. Budget for the largest allowed job over its entire lifetime, including startup and cleanup.
- Supply an existing gateway principal and `workspace-admission` sidecar in the values files. Terraform grants the gateway permission to publish validated runtime versions and reserves their costs under the internal `workspace-job` family. Existing templates and external ConfigMaps stay in place. The admission sidecar uses the gateway image.
- Configure wildcard DNS, TLS and routing for the controller's public views. The origin must match `POCKETCODER_PUBLIC_VIEWS.origin`. Each preview uses its own hostname. Only the authenticated gateway issues links.
- Provision a dedicated private S3-compatible bucket with short retention for `runs/`. Allow read, write and existence checks under that prefix. Ensure the worker and client can reach its HTTPS endpoint. Supply a Kubernetes Secret with a `storage.json` key containing `endpoint`, `region`, `bucket`, `accessKeyId` and `secretAccessKey`. Keep credentials out of Terraform, project files and workspace images.
- Review a saved plan with launches closed first. Verify admission and the wildcard route before enabling launches. Follow the [smoke test](../workspace/README.md) with a project of your choice.
