# Remote execution and automation

Prompt Studio keeps remote provider protocols inside extensions. The core host owns workspace and run state, authentication, secret storage, request policy, and audit records.

For the user view, see [Local and remote work](../../guides/concepts/0004-local-and-remote.md).

## Remote workspace flow

1. A workspace type provider creates or resolves a workspace through a named connection.
2. The host stores the provider id, opaque provider reference, provider state, capabilities, and `execution_kind = remote`.
3. A compatible harness declares `cwdRequirement: "optional"`.
4. Session start, resume, reattach, and message reads receive the same remote execution target.
5. The harness uses its host-managed connection to call the remote control plane and streams neutral session patches back to Prompt Studio.

Remote session starts use the stable Prompt Studio session id as the provider idempotency and correlation key. Follow-ups use a stable request id. A provider must deduplicate these requests and support cleanup by the known remote session id, including when cancellation arrives after acceptance but before the response reaches the host.

The host does not invent a local path for a remote workspace. Local file and terminal APIs stay absent. Provider credentials never enter the provider reference, workspace record, extension settings, command input, child-process environment, or logs.

## Cloud test execution

Cloud Control owns repository uploads, execution, result collection, and cleanup. The [source upload](../../../extensions/cloud-control/src/testing/source.ts) includes the candidate and selected comparison-base Git histories. Clean committed snapshots retain their original HEAD; working-tree edits become a child commit in the runner. Host Git configuration, templates, hooks and credentials stay on the host.

Equipped test templates use an extended runtime image with Docker CLI, Compose, Buildx and the pinned Node runtime. An [operator-owned admission service](../../../extensions/cloud-control/operator/docker-admission.ts) adds a dedicated Docker daemon to each approved test Pod and places it on a separate trusted worker pool. The runner and daemon share the same workspace path for bind mounts. Image-evidence probes receive matching scheduling without Docker privileges. The image and admission policy belong to the Cloud Workspaces deployment.

The [testing guidance](../../guidance/0005-testing.md#cloud-execution) owns the policy for choosing cloud execution, required coverage and local fallback. The [cloud test workspace guide](../../guides/development/0024-cloud-test-workspaces.md) describes operator setup and qualification.

## Named connection boundary

A connection contribution declares its allowed HTTP methods, path prefixes, authentication shape, and streaming support. Project settings hold the base URL. The device stores credential references and sign-in metadata separately, and the secret bytes live in the host secret store. Projects can share a sign-in for the same contribution and server origin. Each connection keeps its own check result on the device and clears the displayed result when its credential changes. The request proxy enforces same-origin relative paths, HTTPS outside loopback, bounded request and response sizes, timeouts, cancellation, and no redirects.

To revoke a global sign-in or one shared by project connections, send a DELETE to the connection endpoint with
`credentialScope=all-projects` and `origin` set to the server origin. This works after a project configuration
is removed or the extension is disabled or uninstalled. Set `signInScope=global` or `signInScope=shared` to
select one saved sign-in. The server returns HTTP 400 when both types match the origin and the request omits
the sign-in scope. A global sign-in can only be revoked at its own origin. Origin-based revocation preserves
connection configurations and their project-specific credentials. The SDK accepts the same options in the
fourth argument to `extensions.deleteConnection`.

With an enabled extension, a DELETE without an origin disconnects the declared connection. For a project
connection with `credentialScope=all-projects`, the server revokes the shared sign-in using the project
configuration's origin or the sole saved shared sign-in for that contribution.

The default desktop implementation uses the temporary file store documented in [ADR 0034](../../adrs/0034-temporary-file-connection-secret-store.md). Hosted deployments should inject their deployment secret provider through the same interface.

The gated [SQLite design](../../adrs/0183-local-data-on-sqlite.md) adds an OS keychain provider using
[Bun.secrets](https://bun.sh/docs/runtime/secrets). It probes write/read/delete before selection and
uses mode-0600 files when the keychain is unavailable or the runtime is unsigned. The connections
view reports file mode. Desktop release builds opt in to the probe at compile time. Packaging requires
signing credentials on macOS and Windows and verifies the macOS runtime identity. Linux releases
probe Secret Service. Plain Bun and development builds use files by default, including children
that inherited desktop environment variables. An explicit `PSTDIO_SECRET_STORE=keychain` requests a
probe and `PSTDIO_SECRET_STORE=file` forces files. Native issuer cleanup waits for protected storage
to return before retiring keychain entries. Credentials use service `pstdio`
and a persistent, home-scoped account prefix. Verified chunks fit Windows's 2,560-byte limit, and
files are removed only after complete keychain readback. A mode-0600 inventory contains entry names,
never secret bytes, because Bun cannot enumerate keychain entries. Cleanup touches only that home.
Copying a home to another location creates a new keychain identity; missing secrets require sign-in.

Platform CI can run `CI=true bun packages/pst-api/scripts/keychain-platform-smoke.ts keychain` on macOS, Windows,
and Linux with Secret Service, or pass `file` on Linux without it. This smoke owns a temporary home
and its entries, round-trips a Unicode secret over 6 KB, reopens it and cleans up. Ordinary unit tests
inject a provider and never call the real OS keychain. Platform smoke and packaged signing remain
release gates; injected tests alone do not qualify them.

## Machine request flow

1. A runtime-authenticated user issues a token for one project and exact automation-enabled command ids.
2. The host returns the raw credential once and stores its scrypt digest.
3. The caller sends the machine credential, an `Idempotency-Key`, and command input.
4. The host verifies expiry, revocation, project scope, command scope, and the command's declared params.
5. The host stores the queued run and its first event in one transaction before starting the normal extension command runner. Every later status transition and its matching event use the same transaction rule.
6. Status and event reads require the same principal and command scope.

Idempotency is scoped by principal, project, command, and key. The host hashes canonical input. The same key and input returns the existing run; different input returns `409 idempotency_conflict`. The default rate limit is 60 new runs per principal and project per minute.

Principals belong to one project and are removed with that project. Tokens already issued for the same principal before the storage upgrade keep their shared idempotency history. Each token issued after the upgrade gets its own history. Credentials still need the matching project and command scope to retry or read a run.

Queued work starts again after restart. An idempotent retry also restarts an existing queued run if its earlier in-process launch was interrupted. Work interrupted after it reached `running` becomes a retryable `host_restarted` failure. The caller may submit a new logical request with a new idempotency key.

Cancellation aborts the command environment before the run becomes terminal. The signal reaches workspace creation, session scheduling, harness work, and connection requests. If a remote provider accepts a workspace after cancellation, the host calls the provider's `cancel` or `delete` method before it marks the workspace cancelled. Public cancellation and shutdown both stop waiting after a bounded grace period when extension code ignores the signal. A timed-out public cancellation returns `409 automation_cancellation_pending` and leaves the durable run nonterminal until execution cleanup settles.

Terminal runs, validated inputs, bounded results, and their events are retained for 30 days. The host prunes them at startup. Token records remain available for revocation and audit until their project is deleted.

## Experimental SQLite automation

The preceding durable-run behavior remains the released default. Under `PSTDIO_EXPERIMENTAL_SQLITE=1`,
the Phase 3 service primitives use a process-owned registry instead of run tables. The full API refuses
this opt-in until Phase 4 supplies its records services; the flag does not upgrade existing homes.

Run IDs are the SHA-256 of principal, project, canonical command and idempotency key. A retained run
with the same input is returned; changed input returns `409 idempotency_conflict`. The registry holds
at most 1,000 runs, evicts the oldest terminal entries for capacity, and expires terminal entries
after 24 hours. Active runs are retained; admission refuses when all 1,000 slots are active. Rate
counting survives result eviction. Shutdown cancels queued and running work, and restart recovers
nothing. Unknown run, event and cancellation reads return `404 run_unknown` after restart or eviction.

Commands receive `ctx.run.id`, and scheduled commands also receive `ctx.schedule.occurrence`. These
are identities for derived effect IDs, not an exactly-once guarantee. A retry after restart or
eviction executes again, and changed input is no longer detected. Appends, messages and external
service effects can repeat. Phase 4 adds the records ID helper and migrates first-party effects.
Schedule cursors persist only the latest local occurrence and status per schedule; occurrence history
belongs to the extension. Valid-token denied attempts and run lifecycle transitions use runtime logs.

## Deployment and threat model

Internet-facing deployments must terminate TLS before the Prompt Studio API and restrict normal runtime routes to the trusted dashboard origin. Only `/v1/projects/{projectId}/automation-runs...` accepts machine credentials. Machine credentials are rejected on all other routes.

The design limits these threats:

- A stolen token is limited by project, exact command ids, expiry, revocation, and rate limits.
- A malicious extension cannot read stored connection credentials. It can only send requests allowed by its declared connection policy.
- A caller cannot use a connection as a general proxy because paths are relative, origins cannot change, and redirects are rejected.
- Duplicate webhooks cannot duplicate accepted work when they reuse their stable idempotency key.
- Denied valid-token scope attempts create an activity record without storing the credential.

Operators must still protect the host account, storage root, deployment secret provider, and TLS boundary. A process with full access to the Prompt Studio host has the same trust as the host itself.
