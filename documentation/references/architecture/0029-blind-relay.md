# Blind relay

The blind relay stores and forwards encrypted data for [0014 · RB 9.A.1](../../requirement-book/book.json).
It cannot read project content. Clients encrypt, merge and decide what data means. The relay
keeps one latest state per document and the updates after it, and it checks access, sizes and
quotas from metadata alone.

Released clients sync each extension's records through its own
[record stream](../../adrs/0102-record-stream-sync.md). The SQLite pilot uses
[one stream per space](0026-synchronization-contracts.md#sqlite-pilot).
Both appear to the relay as encrypted documents.

## Protocol 2 and project upgrades

The SQLite client addresses `records-v2` separately in the shared project space
and the signed-in user's private space. A latest state names encrypted page
blobs directly. It includes a summary of device counters and the sequence
through which it covers accepted updates. Older documents can still refer to
trees of blobs. Keep the protocol 1 manifest routes and their reachability
checks while those documents can be read.

An oversized encrypted update can travel as a blob with a small pointer in
the update stream. The update envelope limit below does not cap the size of
a text field. A protocol 2 client can upload a blob of up to 8 MiB in one
request. The relay checks the declared length and hash before accepting it.
Larger uploads use the multipart routes.

1. An authorized client explicitly sends a project cutover request. Under the
   project lock the relay changes the format once and records the time.
   The response includes the last protocol 1 sequence of each shared document
   and each private document belonging to the caller. Retrying does not
   restart the retention period.
2. Protocol 1 uploads return HTTP 426 with `project-upgraded`. A bridge client
   stops uploading, reads the frozen documents and records the heads it
   applied. Local edits remain available for the [upgrade](0025-database-upgrades.md#sqlite-pilot).
3. After 30 days, cleanup can retire protocol 1 payloads. The relay keeps
   the project format and the frozen heads. A later read of a retired
   document returns HTTP 410 with `document-retired`. Treating it as a new
   empty stream could incorrectly certify an incomplete device.

Projects that have never cut over stay on protocol 1. This retention window
has no effect on the user's local PGlite backup.

## Protocol

The protocol lives in `packages/pst-sync-contracts/src/protocol/` and is part of the package's main export. It uses Zod and the package's shared
identity and SHA-256 schemas.

| Message | Fields |
| --- | --- |
| Update | `updateId`, encrypted `payload`, `blobIds` |
| Latest state | `stateId`, `baseStateId`, `through` (last included update), encrypted `payload`, encrypted `summary`, `blobIds` |
| Blob | `sha256` and `byteLength` of the encrypted bytes, uploaded in one request or numbered parts |
| Live message | `spaceOwner`, opaque `topic` and encrypted `payload` |

Every other value the relay keeps is routing metadata (R9): project ID, document ID, owner
of private project data, sending device, sizes, times, update IDs, sequence numbers and blob IDs. IDs are
strings of 16 to 128 letters, digits, `_` or `-`. Blob, update and state IDs are random. A
document ID is a keyed hash of the document name, so devices of a space find the same document
while the relay learns nothing about the name. See [Encryption](#encryption).

Every request sends `Authorization: Bearer <access token>` and the
`pstdio-sync-protocol` header. Released clients send `1` and the SQLite
Records transport sends `2`. An unsupported version gets HTTP 426 with `error: "protocol-unsupported"`, the supported versions and
a message that tells the person to update (R29). The token's workbench must be the project in
the path. A path for private project data (a `personal` space in the code) must name the
token's user. Previously issued personal-account tokens use the account ID as their private-space owner. Blob ID lists hold at most 100,000 IDs.

For a team project, the account manager signs the opaque addresses of the two published-extension catalog documents into the device access token. Only a token with the team owner's publication permission can append or replace those documents. A granted member can read the catalog and write ordinary project documents. Relay checks these permissions before reading the write body. It does not need an encryption key or an extension name.

Upgrade the account manager and Relay together before enabling team sharing. Relay rejects shared document writes with older team tokens until the device renews. An issued owner's token retains its permissions until expiry. Preparing a new token checks the owner role again before returning it, and extension publication commands check current authority before saving.

| Route under `/sync/projects/~<project>[/spaces/~<owner>]` | Method | Result |
| --- | --- | --- |
| `/cutover` (project only, protocol 2) | POST | Frozen document IDs, space owners and last sequences visible to the caller |
| `/blobs/~<blob>` (protocol 2) | PUT bytes with `pstdio-sha256` and `Content-Length` | `{}` |
| `/documents/~<document>/updates` | POST update | `{ sequence, duplicate }` |
| `/documents/~<document>/read` | POST `{ after }` | Latest state metadata and the updates after `after`, or `state-required` |
| `/documents/~<document>/state` | POST latest state | `{ state }`, or 409 `stale-state` with the current state |
| `/documents/~<document>/states/~<state>` | GET | Encrypted latest-state bytes |
| `/blobs/~<blob>/begin` | POST `{ sha256, byteLength }` | Part size and the parts already stored |
| `/blobs/~<blob>/begin-manifest` | POST `{ sha256, byteLength, children }` | Part size and stored parts; children must already be complete |
| `/capabilities` (project only) | GET | `{ protocolVersion: 1, features: ["blob-references-v1"] }` |
| `/blobs/~<blob>/parts/<n>` | PUT bytes with `pstdio-sha256` and `Content-Length` | `{}` |
| `/blobs/~<blob>/finish` | POST `{}` | `{}` once the full blob is verified |
| `/blobs/~<blob>/read` | POST `{ offset }` | Encrypted bytes from `offset` |
| `/live` (project only) | GET WebSocket | Versioned [topic events and device calls](0030-live-channel.md) |

Manifest upload requires discovery of `blob-references-v1` first. `createDocumentRelay().manifestBlobs()` performs that discovery and returns an uploader bound to the same project and space. Unknown future feature names are allowed. An old relay or a relay without this feature cannot accept manifests; the client never falls back to an ordinary upload for a manifest. Manifest children are immutable, unique, and limited to 256 opaque IDs. They must already be complete in the same project and space. Ordinary `/begin` accepts no child list.

Manifest downloads require the exact authenticated ciphertext length: `manifestBlobs().get(blobId, byteLength)`. The caller first checks that length against its node size limit. The client rejects a conflicting advertised length before reading the body, reads into a buffer of exactly that size, cancels an oversized stream immediately, and rejects a truncated body. Ordinary blob downloads keep their existing API.

Errors use the `syncErrorSchema` shapes. `missing-blobs` lists blob IDs that an update or latest
state names before they finished uploading (R21).

## Encryption

Clients seal every payload with keys from the account manager before it leaves the device (R8,
R12). The relay never holds keys. [ADR 0085](../../adrs/0085-encrypt-sync-data-with-account-manager-keys.md)
records the key model and its known limit.

- `fetchSyncSpaces` (`pst-sync/relay`) reads the project key and the user's private-data key
  from `GET /v1/workbenches/:id/keys` with the device credential. It returns one sync space each.
  The document transport calls it on every synchronization pass, including after access renewal,
  so remaining devices pick up a rotation.
- `sealUpdate`, `sealState`, `sealBlob` and `sealLive` in `packages/pst-sync/src/encryption/`
  build the relay envelopes. The matching `open*` functions read them back and throw
  `UnreadableSyncData` when the device lacks the key or the bytes were changed or moved.
- Sealed bytes name their key generation. New data uses the newest generation. Removing a device
  adds a generation, so the removed device cannot read what is written afterward. Older
  generations stay, so remaining devices read older data (R15).
- `space.documentId(name)` gives the relay document ID for a local document name.

## Documents

Each document has a sequence counter. An update gets the next number. An update ID the
document already has returns its first sequence with `duplicate: true` and stores nothing (R27).

A client uploads a new latest state when updates pile up. It names the state it was built on and
the last update it includes. The relay accepts it only if that base is still current, so two
devices cannot replace each other's work (R18). A retry of the current state succeeds again.

Reading returns the current latest state's metadata, including its encrypted summary, and up
to 1,000 updates, 8 MiB, or what it can fetch in 10 seconds after `after`. Read again while `more`
is true. When the relay already removed updates the client still needs, the read answers
`state-required`, and the client downloads the latest state and reads the updates after its `through`.

## Grace period and cleanup

Accepting a latest state keeps the state it replaces, and the updates after that state, for the
grace period (R20). A device that has the replaced state can still catch up with updates, and a
broken upload can be repaired from that copy. Anything older is already inside the replaced
state, so the relay removes it at once. Cleanup removes the replaced state and its updates when
the grace period ends.

So a document holds its latest state, the updates after it, and one grace-period copy: the
replaced state and the updates after it. Clients upload a new state once the updates after the
latest one pass a size limit, so storage stays below twice the latest state plus the
grace-period copy (R23).

A blob stays while any stored update or latest state lists it, directly or through immutable manifest children. A staged parent protects its children within the existing upload grace. When the last such row goes, the
blob's grace period starts. An offline device's edit that uses the blob within that time is
accepted (R21). Unfinished uploads are removed after the grace period too.

The relay runs cleanup when it starts and then every hour. Cleanup is safe to repeat and to run
on several replicas.

## Storage

PostgreSQL keeps metadata, sequence numbers and the replace-only-if-current check
(`services/relay/src/storage/document-schema.ts`). It also keeps each latest state's encrypted
summary, at most 64 KiB, so clients can compare it without a download. Object storage keeps the
update, latest-state and blob bytes (R47).

Update and state objects get a new random key on each write, so a retry or a lost race never
overwrites stored bytes. When a row goes away, or a write is refused or ignored, its object key
goes to a deletion queue. Cleanup deletes a queued object only when no row points at it. A write
whose commit reply was lost may have stored its row, and its bytes stay.

Blobs reuse the verified multipart asset owner in `services/relay/src/assets`. Each blob is its own
asset owner, so two blobs with equal ciphertext never share stored bytes.

Writes from one account run one at a time under a PostgreSQL advisory lock. That makes the
quota check exact and keeps cleanup from removing a blob while an update starts to use it.

## Limits

Operators set limits through environment variables. Defaults are in `services/relay/src/limits.ts`.

| Variable | Default |
| --- | --- |
| `RELAY_GRACE_PERIOD_SECONDS` | 7 days |
| `RELAY_MAX_UPDATE_BYTES` | 1 MiB |
| `RELAY_MAX_STATE_BYTES` | 64 MiB |
| `RELAY_MAX_SUMMARY_BYTES` | 64 KiB |
| `RELAY_MAX_BLOB_BYTES` | 5 GiB |
| `RELAY_MAX_LIVE_MESSAGE_BYTES` | 64 KiB |
| `RELAY_MAX_LIVE_SUBSCRIPTIONS` | 4096 combined subscriptions, followers, discovery and registrations per connection |
| `RELAY_MAX_LIVE_CALLS` | 128 active calls involving one connection |
| `RELAY_ACCOUNT_QUOTA_BYTES` | 50 GiB |
| `RELAY_MAX_READ_BYTES` | 8 MiB |
| `RELAY_READ_BUDGET_MS` | 10,000 ms per read, after which it stops fetching update payloads |
| `RELAY_REQUESTS_PER_SECOND` and `RELAY_REQUEST_BURST` | 50 per second, bursts of 500, per device |
| `DATABASE_POOL_MAX` | 2 connections in each of the relay's three PostgreSQL pools, and 4 in the account manager's pool |

The relay also holds single-connection control pools and two listeners, so it uses at most 12 connections with the default. Size `DATABASE_POOL_MAX` so the relay, the account manager, migration jobs and any observer fit the server's connection limit; the smallest managed PostgreSQL plans allow about 22. A full server rejects new connections, and the relay answers those requests with 503.

Over a size limit returns 413, over the quota 507 and over the rate 429.

## Access

Project IDs are unique only within one account. The relay keys every project by a hash of the
token's account and project IDs, so two accounts that use the same project ID never share
documents, blobs or live traffic. A team project uses the team account ID for routing. Both HTTP and live requests use the signed user ID for private spaces inside that project.

## Live traffic

Devices share one project connection to `/live`, using the independently versioned
[live protocol](0030-live-channel.md). Topic subscriptions route encrypted events and document
change notices. Subscriber followers receive immediate reader-state transitions. Calls route
to a connected device with a registered procedure and fail immediately otherwise. Only routing
metadata stays in memory; no payloads are queued or stored (R31, R32).

The relay forwards between connections of one process. It runs as one instance (R47).

## Logs

Failures report only fixed codes through the service diagnostics adapter (R11, PS-785). Request
bodies, IDs and errors never reach logs or reports.

## Known limits

- A crash between storing bytes and committing their row leaves an object that cleanup does not
  find.
- Quota checks sum the account's stored bytes on every write. Summaries are not counted.
