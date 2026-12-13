# Self-host Prompt Studio Cloud with Terraform

Use Terraform to provision GKE or DigitalOcean Kubernetes and install Account Manager, Relay, Workspaces, PocketCoder, and optional PSX. Terraform uses Helm to install and update the application chart. Each deployment supplies its own provider settings, domains, image digests, and secret names.

| Provider | Deployment example | Reusable module |
| --- | --- | --- |
| Google Kubernetes Engine | [GKE example](examples/gke/main.tf) | [GKE module](modules/gke) |
| DigitalOcean Kubernetes | [DigitalOcean example](examples/digitalocean/main.tf) | [DigitalOcean module](modules/digitalocean) |

The GKE module supports an existing Standard cluster or a new Standard cluster in an existing subnet. It provides dedicated service and gVisor workspace pools, private PostgreSQL, a PSX bucket, an image registry, and a static edge address. Its optional support release runs the SQL proxy, Relay object store, monitoring, and HTTPS edge. A support release requires GKE 1.36 or later for its pod scheduling policy.

The DigitalOcean module creates the cluster and workspace pool in an existing VPC. Supply an HTTPS Gateway, PostgreSQL, and S3-compatible storage. Use the [DigitalOcean workspace admission policy](../helm/README.md#digitalocean-admission-policy) to configure the shared $200 monthly reservation budget before you allow workspace creation. Both modules cap the workspace pool at 12 nodes.

## Deploy

1. Choose an example and supply its `platform` inputs in a local `.tfvars` file. Configure a separate Terraform backend for each deployment. Supply provider credentials through the normal provider authentication flow.
2. Run `terraform init`, review the plan, and apply it to create the platform. For GKE, enable the Compute Engine, Kubernetes Engine, Cloud SQL, Service Networking, Artifact Registry, and IAM APIs first.
3. Fetch the new cluster credentials and set `KUBE_CONFIG_PATH` to that cluster's kubeconfig. Create the databases, runtime credentials, Kubernetes Secrets, and TLS certificates described in the [application chart reference](../helm/README.md). GKE creates the service databases through Terraform. Configure the matching logins and Secrets before the chart runs.
4. From the application source revision you want to run, prepare its chart archive with `infra/helm/package-cloud.sh`. Enter its path and your values files in the example's `release` input. Workspace creation starts closed. Enable it after verifying the workspace isolation, controller admission policy, and, on DigitalOcean, the budget.
5. Review and apply the application plan. Verify sign-in, two-device Relay sync, workspace launch, and workspace shutdown through your public hostname.

Apply from the same directory and with the same backend for updates. Keep secret contents in the deployment's secret store and pass their Kubernetes names in the values files.

For a fork or a separate hosting repository, pin the Terraform module source and app chart to reviewed revisions of this repository. Keep deployment-specific inputs in the hosting repository.
