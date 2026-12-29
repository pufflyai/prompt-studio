# Relay development

The private `pst-relay` workspace under `services/relay/` serves the blind sync
protocol from [0014 · RB 9.A.1](../../requirement-book/book.json).
It stores encrypted updates, latest states and blobs under `/sync/`, and forwards
transient live messages. It cannot read their contents. The
[blind relay reference](../../references/architecture/0029-blind-relay.md) describes
routing, cleanup and limits. The old grouped-record relay and its recovery proofs
have been removed.

## Owners and storage

`createSyncOwners` in `src/transport/owners.ts` builds the document store, live hub
and rate limit. The runtime reads operator limits with `readRelayLimits(env)` and
runs cleanup every hour. `createRelaySync` owns encrypted documents and blobs;
`createRelayAssets` supplies verified multipart object storage. Close these owners
when their process stops.

PostgreSQL holds routing metadata, update sequence numbers and latest-state
compare-and-swap boundaries. Object storage holds encrypted payloads. Schema changes
start in `src/storage/document-schema.ts` or `src/assets/schema.ts`:

```sh
bun run --cwd services/relay db:generate
```

Never edit generated SQL by hand. Operators run
`migrateRelayStorage(databaseUrl, migrationsFolder)` before opening storage. The
runtime includes generated migrations but does not run them during startup.
Migration 0004 drops the four replaced grouped-record tables. It preserves the
blind document, latest-state, update, blob and multipart tables.

Blob uploads bind an identity to a digest and byte length. Parts stream with
backpressure and exact hash/length checks. Completion verifies the full stored
object before a document update can refer to it. Lost replies reuse immutable
upload intent and acknowledged parts. Range reads verify the provider ETag and
remaining length; clients verify the complete assembled ciphertext. Cleanup follows
the blind protocol's grace period and live blob references.

## Authentication and live delivery

The manager registers one credential per device. The native host exchanges it for
finite project access tokens through `/v1/environment-access`. The relay verifies
those tokens locally against public Ed25519 trust. Device removal denies renewal;
issued tokens keep their original finite expiry. The relay has no manager database,
signing secret or device credential.

The live channel uses its independently versioned protocol. Clients subscribe to document
IDs for metadata-only change hints and subscribe to transient encrypted topics.
Durable catch-up remains authoritative. A reconnect reads missing updates; presence
and live messages never become stored content. See the
[two-dashboard guide](0008-two-dashboard-relay.md) for an isolated application check.

## Permanent project deletion

The account manager retires a cloud identity and creates an operation. The relay
uses its separate service credential to read pending operations at
`/internal/v1/project-deletions` relative to the manager issuer. Configure the same
`PROJECT_DELETION_RELAY_TOKEN` in both services. In Terraform, supply it in the
manager and relay secret maps. In portable Compose, set it once in the deployment
environment. Enable this credential after all serving relay replicas support
retirement.

The relay installs a PostgreSQL barrier after previously admitted project
requests drain. Other replicas reject that scope with `410 project-retired` and
close its live channels when they receive the database notification. The barrier
survives the purge and process restarts. The worker drains registered payload
objects, document history, verified assets and incomplete multipart uploads
without waiting for ordinary retention. A failed purge reports Needs attention.
Retry reuses the operation and resumes from its durable barrier and remaining
rows. The manager marks completion only after the relay acknowledges the purge.

The object provider creates multipart reservations at random addresses. The
relay records the upload ID and assigns it to the project in PostgreSQL before
sending any bytes. If the initiating process dies before that commit, the
provider can still create an empty reservation. It has no project association.
Scheduled cleanup aborts unassigned reservations and skips addresses whose
ownership transaction is still in progress. Empty encrypted blobs use a
verified database record and need no object-store write. A legacy upload that
resumes at a new address keeps its original address for cancellation and purge.

For cleanup diagnostics, check the operation's status in the manager, then query
`relay_project_retirements` by the hashed project key. A row with no completion
time means the barrier is installed and purge can resume. Remaining project rows
in `relay_sync_object_deletions` and `relay_sync_blobs` identify work the worker
still owns. Handoff failures emit the fixed `project_deletion_handoff_failed`
diagnostic. Keep tokens, content and object keys out of logs.

## Move a project to another account

A project can [move between a person's own devices and a team](0007-account-manager.md#move-a-project-between-places).
The relay copies and rewrites nothing. `relay_project_homes` says which project key
holds the data for an account and project. A place without a row uses its own key,
and a place that a project left answers `410 project-retired`. Encrypted history,
sequence numbers, logs and files stay valid, so devices continue where they were.

The relay reads open moves at `/internal/v1/project-moves` with the same service
credential as deletions. An account manager without this route has nothing to move.
For each move, the relay:

1. Asks the account manager to start. A cancelled move ends here.
2. Removes an unrelated older copy in the new place, if there is one.
3. Changes both places in one transaction, gives the storage quota to the new
   account and closes the project's live connections.
4. Reports that it finished. The account manager then changes the project's account.

`relay_project_moves` records finished moves, so a slow replica never repeats one.
Every step can run again after a crash. The project syncs in its old place until
step 3.

Steps 2 and 3 wait until no request uses the project. New requests for that project
wait up to two seconds, then get `503`, and clients try again. Running downloads and
uploads can finish. If they take too long, the relay lets requests through again for
three times as long and then makes a new attempt. Each attempt waits longer, up to ten
seconds.
Moves and deletions share one database connection of their own, so other projects do
not wait for them. Failures, and moves that wait for more than five minutes, emit the
fixed `project_move_handoff_failed` diagnostic.

After the first move, do not go back to a relay version without
`relay_project_homes`. It would look for moved projects under the wrong key and
split their data.

## Build and validation

Use Bun 1.4.4 and Docker with the Compose plugin:

```sh
bun install --frozen-lockfile
bun run --cwd services/relay lint
bun run --cwd services/relay build
bun run --cwd services/relay test
bun run --cwd services/relay test:integration
```

The integration command first builds and runs the actual Docker runtime and smoke
images. It then runs real PostgreSQL/RustFS tests in disposable databases. Checks
cover duplicate updates, stale latest-state rejection, verified blob dependencies,
grace-period retention, account isolation, encrypted storage dumps, live routing,
rate limits, telemetry redaction, finite access and restart persistence.

The built client receives only a relay URL and issued access token. It uploads and
reads blobs, retries updates, receives change hints and verifies denial after token
expiry. A separate operator removes its device and proves renewal denial. The
shutdown smoke retains its 12-reader/10-backend workload and requires the server to
exit before an external table lock is released.

The full 10,000-update storage check remains a manual benchmark:
`bun run --cwd services/relay bench:storage-bound`. See
[relay storage bound](../../references/performance/0003-relay-storage-bound.md).

The isolated runner waits for object storage readiness and bypasses the configured
client proxy only for its local service names and loopback addresses. It mounts
source read-only and never opens the application's database. Each run prints its
unique Compose project name and removes only its own containers and volumes.

## Runtime image and deployment

```sh
docker build -f infra/relay/Dockerfile -t pst-relay:local .
```

The final image contains Bun, built service/storage libraries and migrations. It
runs as the unprivileged bun user, with no source checkout or runtime installation.
Fixture authority code and private keys exist only in separate smoke stages.

Operators supply `DATABASE_URL`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`,
`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` and public signing trust through
`RELAY_ACCESS_TRUST` or `RELAY_ACCESS_TRUST_FILE`. Trust contains the manager issuer,
relay audience and public JWKS. Distribute new public keys before issuing tokens
with them and retain old public keys through token expiry.

`RELAY_HOST` and `RELAY_PORT` select the listener. Source defaults to
127.0.0.1:8080; the image defaults to 0.0.0.0:8080. `GET /health` reports liveness.
SIGINT/SIGTERM stop admission and drain owned work. Cancellable database leases use
a separate control connection so saturated pools and external locks cannot retain
owned queries after shutdown.

Deployment files live under `infra/`. See the
[portable deployment guide](0012-portable-cloud-deployment.md) and
`infra/terraform/` for the infrastructure boundary. CI builds service images and
runs isolated checks; local storage and SDK consumers also need packaged checks
when shared model code changes.

## Provider contract

The reusable `src/assets/objects.contract.ts` probe checks the exact S3 operations used by the adapter: multipart creation/listing/recovery, streamed parts, completion, full reads, conditional ETag reads, immutable byte ranges, empty objects, abort, part-list verification and deletion. It creates random keys under `relay-storage-contract/` and deletes only those probe keys and uploads. The local `test:integration` command runs it against RustFS.

Probe cleanup discovers uploads for every owned key, including lost creation responses. It attempts every key and object deletion even if another cleanup step fails, and reports both the original failure and cleanup failures. A permission failure can still leave temporary data; the error identifies the probe key for later authorized cleanup.

For a later authorized Spaces or other provider check, supply an existing disposable bucket through environment variables and run:

```sh
bun test --cwd services/relay src/assets/objects.contract.p1.integration.ts
```

Required variables are `RELAY_CONTRACT_ENDPOINT`, `RELAY_CONTRACT_BUCKET`, `RELAY_CONTRACT_REGION`, `RELAY_CONTRACT_ACCESS_KEY_ID`, and `RELAY_CONTRACT_SECRET_ACCESS_KEY`. Supply secrets through the environment, not command arguments or committed files. The probe does not create a bucket or change policy. The service needs object read/write/delete, multipart list/abort/part-list access, and bucket listing so missing objects can return 404. Provider access rules must be validated separately.

No live Spaces endpoint, bucket or credentials are configured here. RustFS success does not establish Spaces compatibility. Unsupported provider operations must fail this probe; do not silently replace required behavior.
