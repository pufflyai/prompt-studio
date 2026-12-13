# Two Cloud Workspaces team harness

Run this explicitly from a local operator machine. Nothing registers it with CI or test discovery.
It uses the configured Cloud Workspaces extension to provision and reserve **two independent Cloud Workspaces**, each with its own native process, home, database,
account and device identity. A disposable Kubernetes Job supplies PostgreSQL and RustFS; the owner
workspace runs the source checkout's actual account manager and Relay. The member downloads its
required extension through that manager and object storage, rather than sharing the owner's files.

The identity provider is the existing signed OAuth protocol fixture. Native login, provider token
validation, one-time callback exchange and device enrollment run normally. No Microsoft password or
MFA is involved. This validates team/sync behavior with synthetic Microsoft identities; it **does not
qualify real Microsoft consent, tenant policy, MFA or the currently deployed hosted services**.
The privileged fixture controls bind only to owner-pod loopback and are not part of the production
server build. Credentials stay in private local state or the owned pods, outside uploaded source.

Each run installs narrow network policies for its two pods and storage. They select the run's own labelled pods, so a retained policy never applies to a later pod of the same workspace. The owner admits only this run's two pods on the manager and Relay ports, the member admits no pod traffic, and storage admits only the owner. Egress rules add explicit peers on top of the namespace's existing egress policy. This is required on
[GKE Dataplane V2](https://docs.cloud.google.com/kubernetes-engine/docs/how-to/network-policy#ipblock_behavior_in_gke_dataplane_v2),
where broad IP rules exclude pod traffic. A bounded test run keeps each workspace busy and prevents ordinary reuse while the app runs. The member can reach the manager/Relay; only the owner
receives database/object-store credentials and storage access. Cleanup removes these policies too.

## Prerequisites

- Bun and `pst`, from a project linked to the configured Cloud Workspaces extension.
- `pst pocketcoder.pocketcoder status` reports available. The native runtime descriptor is read from the configured `PSTDIO_HOME` (default `~/.pstdio`); explicit `PSTDIO_API_URL` and `PSTDIO_API_TOKEN` overrides must identify the same operator used by `pst`. These credentials stay on the local machine.
- A configured `kubectl` executable or wrapper with access to that controller's namespace. The runner
  needs permission to create/delete its own Job, Services, Secret and NetworkPolicies, exec into the two workspace
  pods, and read the namespace's `kube-root-ca.crt` ConfigMap. Its UID binds `test` and `down` to the original cluster; they refuse to run if kubectl now targets another one. It does not change controller deployments or use the shared browser preview bridge.
- Network access from both workspace pods to the namespace's disposable services and the package
  registry. The runner copies a checksummed Git archive through the configured Kubernetes transport, then bootstraps a detached app process in a separate source directory with a finite workspace Job deadline. The source build installs the frozen monorepo dependencies and builds the dashboard. Its build home, temporary files and package cache use the owned disk-backed workspace rather than the image's small memory-backed `/tmp`.

## Run the complete scenario

```sh
bun scripts/dev/cloud-team.ts run --kubectl /path/to/configured-kubectl-wrapper
```

Default namespace is `pocketcoder`; use `--namespace NAME` when the controller uses another namespace.
Use `--source /absolute/checkout` to select another clean committed checkout. Working changes must be committed first.
The runner prints a private evidence directory. Use a directory outside source when supplying
`--directory`, and do not publish its contents wholesale: it contains a disposable TLS private key.

The scenario checks:

1. Two different signed-in accounts and device IDs in separate Cloud Workspace pods.
2. Owner creates a team; member accepts a desktop invite code without email delivery.
3. Joining alone grants no project; an explicit grant reveals one project while another stays hidden.
4. Owner requires a minimal extension; the member automatically downloads and activates it.
5. Synthetic records travel owner → member and member → owner through real encrypted Relay storage.
6. Member cannot disable/uninstall the required extension, release its policy or issue team invites.
7. Owner releases policy; the installed extension remains and member enablement controls return.
8. Owner removes member; after the 30-second access-token lifetime, future edits do not reach the
   removed member. Old downloaded data remains; the owner can still read/write.

A failed assertion exits nonzero. Results and original failures are retained as `results.jsonl`. Before removing a failed startup pod, the runner attempts to save a bounded, redacted `<role>-bootstrap.json` log with disk-space evidence. Failure to collect diagnostics is recorded without hiding the original error. A unique holder marker is saved before each launch. Provisioning uses the normal public native command endpoint with a finite 20-minute request allowance, allowing a cold queue to exceed Bun's default client idle timeout. If the response is lost, `down` must recover the exact holder from recent runs; otherwise it reports uncertain cleanup and retains the backend. It never retries provisioning blindly or stops a workspace inferred from creation time.
The runner stops its own Cloud Workspaces and deletes its labelled disposable backend. `--keep`
retains the setup on success or failure for diagnosis. Jobs and workspace runs have finite lifetimes;
use `down` to remove the Services and Secrets. For a saved pair created by the previous installation, run `down` before disabling that installation. The script uses the runner that owns the saved reservation.

## Keep a signed-in pair for exploration

```sh
bun scripts/dev/cloud-team.ts up --kubectl /path/to/configured-kubectl-wrapper
bun scripts/dev/cloud-team.ts test --directory /absolute/printed/private-directory
bun scripts/dev/cloud-team.ts down --directory /absolute/printed/private-directory
```

`up` stops after setup and two-way sync, leaving the owner and member signed in with the extension
managed. `test` is destructive: it releases policy and removes the member. Start a fresh pair for
another complete run. `down` can also clean a partially provisioned pair using its saved state. `test` and `down` read the kubectl path and namespace from that state and ignore `--kubectl` and `--namespace`. If a lost provisioning response leaves one holder unidentified, `down` still stops the workspace it can identify, retains the backend and exits nonzero.
Default lifetime is 60 minutes (`--minutes 10..120`). Do not copy real device credentials into it.

[ADR 0172](../../adrs/0172-temporary-cloud-team-bootstrap.md) records why this local app lifecycle currently uses operator bootstrap rather than generic test-command dispatch. No controller deployment or credentials change is required.

The native apps listen on port 3030 inside their separate pods. This runner qualifies public host APIs
and extension commands; it does not provide simultaneous browser preview links or automate clicks in
the unreleased Cloud Team settings UI. That UI and real-provider qualification remain separate checks.
The existing shared preview bridge is not used or reassigned.
