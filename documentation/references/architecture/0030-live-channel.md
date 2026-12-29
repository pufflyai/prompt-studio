# Live channel

The project owns one `createLiveConnection` (`pst-sync/relay`), shared by document owners,
stream readers and procedure handlers. See [ADR 0130](../../adrs/0130-route-live-traffic-by-topic-and-device.md).
The durable [HTTP sync protocol](0029-blind-relay.md) remains version 1.

## Connect and restore

Connect to `/sync/projects/~<project>/live` with the usual bearer token,
`pstdio-sync-protocol: 1` and `pstdio-live-protocol: 2`. An absent or unsupported live version
gets HTTP 426 with `protocol-unsupported`, supported live versions and an update message.
After a refused handshake, the client probes the authenticated HTTP refusal once to classify a
version error, stops reconnecting and exposes `protocolUnsupported`. The account API returns
an actionable update error through the existing project-opening error display. No new screen
or layout is introduced.

The server sends `{type: "ready", protocolVersion: 2}` before accepting live work.

There is one active connection per authenticated device and project; a replacement closes its
predecessor. The client restores subscriptions, followers, discovery and registrations after
ready. It reads documents again to recover missed notices. Access renewal reconnects immediately;
network failures use the existing increasing reconnect delay. Reader state resets to false on
any disconnect, including renewal. No old payload or call is replayed.

All IDs use the existing bounded identity schemas. Topics and procedures are opaque sync IDs
(16–128 URL-safe characters), derived with `space.documentId()` and distinct names for streams
and procedures. Documents use their own document IDs as topics. Every topic operation includes
`spaceOwner` (`null` for project data, account ID for private data). Authorization checks apply
on each operation, and the same topic bytes in different spaces or projects stay separate.

## Topics and reader state

Client messages:

| Type | Other fields | Effect |
| --- | --- | --- |
| `subscribe`, `unsubscribe` | `spaceOwner`, `topic` | Join or leave a topic |
| `publish` | `spaceOwner`, `topic`, base64 `payload` | Send opaque encrypted bytes to current subscribers other than the sender |
| `follow`, `unfollow` | `spaceOwner`, `topic` | Follow remote reader state or stop following |
| `discover`, `undiscover` | `spaceOwner` | Join or leave the reserved new-documents control topic for that space |

`follow` always answers with `{type: "subscribers", spaceOwner, topic, active}`. Subsequent
messages arrive only when remote readership changes between zero and nonzero. A device's own
subscriptions do not count as remote readers. Close and expiry remove all of its routing state.
`createLiveConnection.follow()` initializes readers to false. Build and send streaming text only
while it reports true; no heartbeat is required. Multiple local readers share a reference-counted
subscription. `sealLive` and `openLive` bind ciphertext to the sender, space and topic.

Publications arrive as `{type: "event", spaceOwner, topic, deviceId, payload}`. A committed
update or latest state sends `{type: "changed", spaceOwner, documentId, lastSequence, stateId}`
only to that document's subscribers. The first committed content also sends `discovered` with
the same metadata to discovery subscribers that do not already subscribe to the document.
Retries and later writes do not generate discovery events. Discovery is an ephemeral hint,
not a stored directory: encrypted owner metadata discovers document names during catch-up.

The application owns its shared channel in `startRelayRuntime`. Each sync owner has a separate
drain, cancellation signal and status. A document failure retries only that owner with an increasing
delay; it never reconnects healthy owners. `createDocumentRelay` subscribes through the owner's
`subscribe` callback before reading. Ordinary changes wake only matching owners; discovery can
wake owners to read their encrypted directory. PS-1014 owns finer session sync cost and reader
integration; this protocol supplies the events it needs.

Owners with exact document workers can route change notices and subscription admission catch-up
to those workers while a directory scan is still running. Their ownership predicate filters foreign
discovery notices. Owner retry registers foreground documents again before resuming its directory
drain. Closing an owner waits for both kinds of work and releases its subscriptions.

Planned access renewal restores the socket's routing state while preserving active durable work.
The local disconnect event distinguishes renewal from lost connectivity, which cancels the owner
attempt. Owners refresh their encryption keys on readiness independently of their retained attempt
signal; a new key generation replaces generation-specific state.

## Calls

A callee sends `register` or `unregister` with `spaceOwner` and opaque `procedure`.
A caller sends `call` with `id`, `spaceOwner`, `deviceId` (destination), `procedure` and encrypted
base64 `payload`. IDs are unique among that caller connection's pending calls. An absent device
or registration returns `{type: "call-error", id, error: "unavailable"}` immediately.

The callee receives `invocation` with a relay-generated `id`, the authenticated caller's
`deviceId`, `spaceOwner`, `procedure` and unchanged `payload`. Relay invocation IDs prevent
collisions between callers and cross-connection replies. Only the selected callee may answer.
The callee sends `result` with that invocation ID, `payload` and `done` (false for partial results,
true for completion), or `call-error` with `failed`. The caller receives its original ID and the
callee's device ID on results. Client `call()` resolves with the final payload and sends partials
to its callback.

The caller sends `cancel` with its original ID. The callee receives `cancelled` with the
invocation ID; the caller receives a `cancelled` error. Disconnecting either side ends pending
calls with `disconnected` for the remaining side. Late replies after cancellation are ignored.
`limit-exceeded` refuses a call when either participant reaches its active-call limit.
`register()` handlers receive an abort signal and a partial-result sender. Cancellation prevents
further results from reaching the socket; handlers must stop their own work when aborted.

Remote procedure owners must seal calls with `sealDeviceCall` and open them with `openDeviceCall`
before executing a command. The callee resolves the caller's trusted Ed25519 public key from its
authenticated device directory, never from the received payload. The encrypted signature binds
the project, space, caller, destination, procedure and command bytes. This channel does not enroll
device signing keys or implement remote commands; PS-827 owns those behaviors and command replay
protection. Raw `call()` transports ciphertext and cannot authenticate command semantics itself.

## Delivery and limits

Delivery is at most once, ordered by WebSocket arrival for a sender and topic. There is no
retention, subscription snapshot of payloads, durable call state or offline queue. Router state
contains connection references, bounded IDs and flags, never payloads. Nothing uses relay storage.
A slow socket (`send` returns zero or less) closes with 1013. Reconnect and read documents.

Malformed messages and unauthorized private spaces close with 1008. Oversized messages close
with 1009. Rate or routing-state limits close with 1013. Operator defaults are 64 KiB decoded
payload, 4096 combined topic subscriptions/followers/discovery/registrations, and 128 active calls
per connection. HTTP requests and live messages share the authenticated device's rate bucket across
projects. Retained routing operations carry a `requestId`; the relay answers with `control-result`
with that ID and `retryAfterMs`: zero when applied, a positive delay when throttled, or null when
operator limits disable live work. A throttled operation is not applied. Sending another routing
operation before its retry window closes the socket with 1013.

The client reconciles desired routing state one acknowledged operation at a time, removing retired
state before additions. On throttle it waits, then derives an operation from current desired state.
It retains no live payload or call for retry. Disconnect clears applied state and pending responses;
ready replays current desired state. A permanent refusal reaches the existing account error display.
No per-topic polling or timers run on an idle channel.

Routing runs inside one relay process. Several processes will require a forwarding layer while
preserving these project, space and device boundaries.


## Native editor presence

Native editors use one encrypted project presence topic derived from `space.documentId(["pstdio.native-document-presence", "v2"])` (with the array JSON-encoded before derivation). Its frames and sender/topic identity are authenticated by the live encryption envelope. Topic admission republishes current local participants. Presence delivery runs independently of held durable document work.

Each shared socket resets retained server controls on every reconnect. Its local disconnect event distinguishes planned credential renewal from loss of connectivity. Renewal cancels old presence encryption/decryption but retains remote participant leases and active durable document jobs; a real disconnect clears remote presence and retires the owner attempt. Exact document hints and their admission catch-up use the same per-document workers, including after an owner retries.

## Shared extension resources

The first release covers resources already shared with authorized project members. See [invocation authority](../extensions/0030-invocation-authority.md) for grant ownership. The host checks a verified browser session, current team grant, read-only resource resolution and the owner’s `view`, `join-presence` and `broadcast` decisions. The host checks again on account changes and every five seconds. A stalled check expires after ten seconds. These leases convey no authority to run commands. Protected actions still check current access at execution.

Declare `resolveMany`, `authorizeAccess` and `live` on the resource kind and request `resources.live` on its webview. A definition such as `live: { state: { x: "number", y: "number", selected: "strings" }, events: { highlight: { id: "string" } } }` requires exact fields. Values are finite numbers, booleans, strings up to 512 characters or arrays of up to 32 strings of 128 characters each. State fields may be null. The host refuses messages above 3,000 UTF-8 bytes.

Use the SDK from the owning resource view after the user opts in.

```ts
import { openResourceLive } from "@pstdio/sdk/extensions";

type View = { x: number, y: number, selected: string[] };
type Events = { highlight: { id: string } };
let ready = false;
const live = openResourceLive<View, Events>(host, {
  visible: true,
  onUpdate(update) {
    if (update.kind === "ready") ready = true;
    if (update.kind === "unavailable") ready = false;
  },
});
const onMove = () => ready && live.state({ x: 24, y: 58, selected: ["card"] });
const onHighlight = () => ready && live.event("highlight", { id: "card" });
const onCancel = () => ready && live.state(null);
const onDispose = () => live.close();
```

The desktop client equivalent is `client.live.open({ resource, visible: true, onUpdate })`. Each snapshot lists the other views, including those on this host, grouped by person with distinct device and view IDs. When another view belongs to you, its group has `self: true`. Count that group once, including yourself. An event includes the verified sender and targets the view IDs present in the sender’s roster. A newly connected peer must first announce its view. Sequence numbers suppress duplicate events and stale state, including delayed frames after a departure. Use it only as a transient display hint. On `unavailable`, discard all remote data and continue editing locally. Sends report `sent` (accepted locally, delivery is best effort), `unavailable`, `invalid` or `limited`. Nothing queues for reconnect. Clear transient state on cancellation or refused edits and close when hidden, opted out or disposed. Never include chat drafts, form input or private data.

Under RB 9.A.13 and RB 9.A.36 the existing project connection carries encrypted, memory-only frames. A versioned topic uses a keyed identifier for the canonical project, extension, resource kind and ID. The relay supplies the authenticated person and device separately. The host batches changes for other local views over 32 ms independently of relay capacity. It answers a newly seen view with current state on the next available relay tick. It coalesces network state every 100 ms, refreshes idle views after five seconds and expires peers after fifteen. A device shares twelve publications per second across its views. Events can consume at most four, reserving eight for state and departures. At most 64 separate resource slots per connection keep document slots available. Resource publications reserve half the relay burst for ordinary traffic and drop under socket pressure. With a one-token burst, both kinds of traffic share that token. Saved positions travel only through ordinary record synchronization.

After authorizing a visible resource subscription, the runtime can advertise a WebSocket for state writes. The browser uses its existing owner credential and the view's private posting token. A client opens at most two such sockets. Each allows twelve unacknowledged snapshots, one pending clear and one replaceable value. An unavailable upgrade leaves the view on the bounded HTTP sender. Losing an established socket retires the subscription before switching to HTTP with a fresh token. Events still use HTTP and updates arrive over the shared session stream.
