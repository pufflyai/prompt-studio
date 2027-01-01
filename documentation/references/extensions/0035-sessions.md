# Agent sessions

Start agent sessions from an extension, follow them, change queued requests, and read saved history.

## Sessions

`ctx.sessions` exposes the host's session operations inside the current project. `ctx.sessions.get(sessionId)` and conversation reads also include `projectId`, `agentSessionId`, `sessionFileId`, and saved harness `params`. Mutations reject missing or foreign sessions. Reading a synced personal conversation does not start execution on this device; continue it on its owning device.

| Method | Behavior |
| --- | --- |
| `ctx.sessions.getConversation(sessionId)` | Returns `{ session, messages }`, including pending queued messages. |
| `ctx.sessions.getConversationSources(sessionId)` | Reads checkpoint and native history separately, with source errors. |
| `ctx.sessions.getQueuedMessages(sessionId)` | Reads the pending messages and queue without loading conversation history. |
| `ctx.sessions.stream(sessionId, onEvent, { signal }?)` | Awaits snapshot and live events: `ready`, `patch`, `approval_request`, `queued_messages`, and `end`. The callback receives a typed `{ event, data }` value and may return a promise for backpressure. |
| `ctx.sessions.retainResources(sessionId)` | Returns `{ close() }` to keep idle harness resources while needed. |
| `ctx.sessions.approve(sessionId, { id, decision })` | Resolves a tool approval request with `approve` or `deny`. |
| `ctx.sessions.rename(sessionId, title)` | Renames the session; trims and rejects an empty title. |
| `ctx.sessions.archive(sessionId)` | Archives the session and records its activity. |
| `ctx.sessions.delete(sessionId)` | Deletes an inactive session. Active or queued work must be stopped first. Workspace files and native history are kept. |
| `ctx.sessions.updateStatus(sessionId, status)` | Uses the host's status transition service. Use `stop` to cancel execution. |
| `ctx.sessions.listActivity(sessionId, input?)` | Returns `{ items, nextCursor }`; accepts `eventType`, `from`, `to`, `cursor`, and `limit`. |
| `ctx.sessions.removeQueuedFollowUp(sessionId, queuePosition, expectedRevision?)` | Removes a pending request; rejects a stale revision or a request being consumed. |
| `ctx.sessions.moveQueuedFollowUp(sessionId, queuePosition, input)` | Moves a request `up` or `down`, optionally by `steps`, with `expectedRevision` and `expectedOrder` guards. Returns its new `queuePosition`. |
| `ctx.sessions.checkHarnesses(inputs)` | Checks up to 50 harness, model and option choices in order against this project's enabled harnesses. Each result includes `supportsTextGeneration`, effective run options in `params` when present, and an optional `reason` when unavailable. No session starts. |
| `ctx.sessions.generateText({ harness, prompt, system?, timeoutMs? })` | Asks a model for a short text and returns `{ text }`. Creates no session and gives the model no tools or project files. Rejects when the harness has no `generateText`. Keep quoted or untrusted text in `prompt` and your instructions in `system`. |
| `ctx.sessions.getDraftHarnessCommands({ harness, workspaceId? })` | Discovers native commands before creating a session. `harness` uses `{ harnessId, model?, params? }`. |
| `ctx.sessions.getHarnessCommands(sessionId)` | Reads native commands and modes for an existing session. |
| `ctx.sessions.invokeHarnessOperation(sessionId, operation, expectedHarnessId?)` | Runs a native command or control through the host's execution and cancellation rules. |
| `ctx.sessions.resolveSessionId({ harnessId, agentSessionId, cwd? })` | Resolves a native identity within this project; rejects ambiguous matches. |
| `ctx.sessions.uploadAttachment({ name, data, mimeType? })` | Uploads supported attachment bytes. Returns the canonical attachment fields, including `fileId`. The same type and size limits apply as in the app. |
| `ctx.sessions.readAttachment(fileId)` | Reads attachment bytes from this project. |
| `ctx.sessions.deleteAttachment(fileId)` | Deletes an unsubmitted attachment; submitted or in-flight files are kept. |

Conversation patches may replace all `/messages` or update an individual `/messages/<index>`. While a stream callback is busy, pending conversation changes are coalesced into a current `/messages` snapshot. Apply each patch to the conversation instead of waiting for a particular indexed patch.

Streams and resource retention are released when the invoking command ends or is cancelled. Closing a stream or retention handle does not stop the agent session. A webview can forward stream events through a command declared with `streamOf`, using `await ctx.stream.write(event)` in the callback. See [command streams](0003-command-and-process-api.md#stream-command-output).

`ctx.sessions.create` also accepts `operation` to start with a native command instead of a prompt, and returns its optional `operationResult`. `ctx.sessions.followup` accepts `harness` to select the next harness, model, or parameters, `questionResponse: { callId?, answers }` to answer a structured question, and `summaryFromSessionId`, `summaryFormat`, and `summaryRole` to include another project session's summary. Attachments remain references of the form `{ file_id }`. An answer to a question cannot include attachments. Existing `expectedRun` guards still reject continuation after execution changes.

Use `await ctx.sessions.stop(sessionId)` to cancel a session in the current project and its queued follow-ups. It supports queued, running, and awaiting-input sessions. The host waits for the harness's stop acknowledgement when the harness supports it. Harness failures and a change of execution owner reject the call; a caller must not report a successful stop in that case. Read the session again before deciding what to do next. Missing sessions and sessions from another project are rejected. Calling stop on a terminal session also records explicit stop intent and cancels its queued follow-ups. An uncertain live-input delivery remains recorded for host recovery.

Use `ctx.sessions.query(input?)` to read sessions in the current project. It returns `{ items, nextCursor }`. Each item includes `agent` (harness ID), `last_selected_model`, `workspace_id`, status, archive state, anchors, creation and update times, latest-run start and end times, and `usage`.

Filters can be combined:

- `status`: an array of statuses; an empty array matches no sessions.
- `agent`: a harness ID.
- `workspaceId`: a workspace ID or shorthand in this project. A missing or foreign workspace rejects with `Workspace not found`.
- `anchor`: `{ type, id }` for an attached resource.
- `createdFrom`, `createdTo`, `updatedFrom`: inclusive ISO timestamp bounds.
- `includeArchived`: defaults to false.

Pages are ordered by `created_at` descending, then `id` descending. `limit` defaults to 50 and is clamped to 1 through 200. Pass the opaque `nextCursor` to read the next page. Invalid cursors and cursors from another project restart at the first page. New sessions added before the cursor do not shift later pages.

```ts
import type { ExtensionSessionSummary } from "@pstdio/sdk/extensions";

const sessions: ExtensionSessionSummary[] = [];
const createdFrom = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
let cursor: string | undefined;
do {
  const page = await ctx.sessions.query({
    createdFrom,
    limit: 200,
    cursor,
  });
  sessions.push(...page.items);
  cursor = page.nextCursor ?? undefined;
} while (cursor);

const counts: Record<string, number> = {};
for (const session of sessions) {
  const harness = session.agent ?? "unknown";
  counts[harness] = (counts[harness] ?? 0) + 1;
}
```

`last_request_started` and `last_request_ended` describe the latest run only. `usage` sums the saved conversation's input, output, cache read and cache write tokens. It is null for sessions with no recorded usage, including old sessions until their next save. Show the number of sessions with unknown usage alongside any total. See [session token totals](../../adrs/0119-session-token-totals.md).

Without a workspace filter, `workspace_id` is the earliest linked workspace, with link ID breaking timestamp ties. With a workspace filter it is the selected workspace. Multiple links do not duplicate session items.

`get()` and `create()` also expose the typed harness ID as `agent`. Use `query()` or `query({ workspaceId })` to list sessions. Read every `nextCursor` page when a command needs the full history. Results are newest first and exclude archived sessions unless `includeArchived: true` is set.

Views can refresh on `viewDataEvents.sessionsChanged` (`view.sessions.changed`). Query with `updatedFrom` and merge by session ID. Webviews read sessions through an extension command using `commands.execute`.

### Workspace presentation and device capacity

Use `ctx.workspaces.getDevice()` to read the current runtime’s device ID and name, including when signed out.

Native file views can declare `saveMode: "manual"` to retain drafts until an explicit save. Declare `document: { metadataKey: "path" }` when a resource contains several documents; this keeps editor identity stable when unrelated metadata changes. Match the page's document declaration. Workspace text sources accept `{ kind: "workspace", workspaceId, path }` for a selected local workspace; omitting `workspaceId` keeps the default project-folder behavior. Source validation enforces the current project, local execution, readiness and file capabilities. Resolve and project such a source through `ctx.workspaces.readFile(workspaceId, path)` and `writeFile(workspaceId, path, { content })`; these APIs observe the source bytes and reject stale writes. `ctx.workspaceFiles` continues to address the invocation workspace.

Native tree nodes support `rowVariant: "file"`, a `fileName` icon hint and `showContextMenuTrigger`. An action with a single text input can declare `inputPresentation: { kind: "inline", field: "name", placement: "child" }` to create under the row, or `placement: "replace"` to rename it. The host owns pending input, Escape, validation errors and command submission. `copyText` copies a declared string during the user gesture.

Use `workbenchCommands.openWorkspaceTerminal` with a workspace resource to open the persistent platform terminal. `workbenchCommands.revealWorkspaceEntry` takes `{ path }`, relative to that resource's authorized local workspace, and appears only when desktop reveal is available. Extensions must not call desktop globals. Resource-list enum options can declare `noteAction` to open details from a group note independently of expanding the group or Add.

## Queued conversation requests

The host provides these project-scoped `ctx.sessions` methods:

- `getQueuedFollowUps(sessionId)` returns full saved requests, their revisions, and the active run precondition.
- `updateQueuedFollowUp(sessionId, queuePosition, input)` saves the full request and returns its new revision. Send `expectedRevision`; omitted fields retain saved values. `model: null` selects the provider default, `params: null` resets supported defaults, and `attachments: []` clears references.
- `combineQueuedFollowUps(sessionId, targetPosition, { sourcePosition, sourceRevision, targetRevision })` atomically combines compatible requests.
- `steerQueuedFollowUp(sessionId, queuePosition, { expectedRevision, expectedRunStartedAt })` returns an accepted, rejected, or uncertain outcome.

An active `HarnessSession` may provide `steer({ deliveryId, prompt, attachments, signal })`. It must use native input without cancelling or starting a turn. Before returning accepted, emit exactly one normalized user message whose ID is `deliveryId`. Native history must preserve that correlation for recovery. A successful pipe write alone is insufficient. A transport failure after input may have been sent is uncertain. Only return rejected when native input was definitely refused. Older harnesses remain supported without this optional method.

## Recover a session submission

`ctx.sessions.submissions.submit(input)` admits a new session or continuation with a caller key. `ctx.sessions.submissions.get({ key })` reads its receipt. They need extension API 0.6.6 or later. The existing `create` and `followup` remain supported. This is general session infrastructure under RB 1.A.3 and RB 1.A.4.

```ts
const request = {
  key: "external-event-42",
  target: {
    kind: "new" as const,
    title: "Review changes",
    workspaceId,
    harness: { harnessId },
  },
  prompt: "Review the changes.",
};
const receipt = await ctx.sessions.submissions.submit(request);
// Retry this same request after a lost response, including after host restart.
const recovered = await ctx.sessions.submissions.get({ key: request.key });
```

For a continuation, set `target` to `{ kind: "existing", sessionId, expectedRun? }`. The optional guard contains `status`, `startedAt` and `endedAt` from the observed session. A first submission checks the guard atomically with queue admission; an identical retry recovers the admitted request without reapplying a stale guard. An existing target executes on this host. Remote forwarding and exclusive session reservations are outside this capability.

Set `steer: true` on an existing target to send the prompt into the session's running request instead of queueing a new turn, for example when a person replies in a thread while the agent works. It applies when the harness accepts live input, the run uses the session's current model and settings, and no question or approval is open. The submission then joins that request: its receipt has the same `requestId`, status and assistant messages, so a caller posting one reply per request posts one reply for the run. `submit` returns once the delivery is reserved; the agent takes the input at its next step, which can follow a long tool call. If the run cannot take live input, the prompt is queued as usual with its own request. If the agent refuses it after reservation, it becomes an ordinary queued follow-up and the receipt changes to that request. `steer` requires extension API **0.6.7** and is ignored together with `expectedRun`.

With extension API **0.6.8**, set `steerIfRequestId` to a previous receipt’s `requestId` to join only that request. The host checks the ID when it reserves live input. If another request is active, the prompt queues separately. The ID constraint also applies when `steer` is true. Setting `expectedRun` disables live input. Older hosts reject the field.

For admission that depends on extension storage, pass `precondition: { recordId, revision }` or `preconditions: [{ recordId, revision }, ...]` (1–32 entries). When both are present every guard applies. Guards only address records owned by the invoking extension and project. The host checks all revisions under the storage owner lock inside the queue-admission transaction; a missing, deleted or changed record refuses new work. Guards are excluded from the request fingerprint, so an accepted receipt remains recoverable after those records change.

For harnesses that discover `AGENTS.md` in the working directory, write the approved file in an extension-owned workspace and submit its `workspaceId`. Keep the task itself in `prompt`. The host accepts the prerelease `target.instructions` field only to recover an exact prior request. Upgrade retires host-generated files and fails unfinished work that depended on them. Check the receipt and session history before starting a replacement task with a new key.

The host scopes keys to its authenticated owner, invoking extension and project. A supplied identity cannot change that scope. Input object keys are canonicalized before hashing. Changing the fingerprinted payload under an admitted key throws `idempotency_conflict`. Save and reuse the key and the same payload. Storage guards can change on a retry. Receipt reads recheck project/session access and cancellation. The session, queued request, receipt identity and initial workspace association are durable before execution starts. Caller cancellation after admission does not retract the saved work.

A receipt supplies `projectId`, `deviceId`, `sessionId`, `requestId`, `status`, `assistantMessageIds` and, on termination, `exitCause`. The device identity matches `ctx.workspaces.getDevice()`, including when signed out. Status is `queued`, `running`, `awaiting-input`, `completed`, `failed` or `cancelled`; `accepted` is reserved for admission acknowledgement. Read assistant messages through the existing conversation API and select only the receipt's IDs. These IDs exclude user, tool-role and unrelated request messages. Assistant messages retain their normal parts, so consumers deliver only the supported assistant text parts. A completed request can have no output. Terminal receipts survive queue cleanup.

Submissions keep immutable queue payloads and wait for the preceding native execution to finish. They cannot be combined, edited, moved across another submission or delivered as live steering. Explicitly removing pending work records a cancelled receipt. This keeps request identity and terminal results stable while existing create/followup callers retain their queue behavior.

Keys remain while their session is retained. Deleting a session clears output references and retains a no-content tombstone for 90 days; a known tombstoned key throws `expired_submission_key`. Expired tombstones are removed on the next read in that owner/extension/project scope. Use a fresh key for genuinely new work. Project erasure removes its receipt metadata with the project.

## Bounded saved-history reads

`ctx.sessions.history.search(input)` searches a selection of at most 50 authorized
session IDs. `ctx.sessions.history.read({sessionId,messageId?,cursor?,limit?,maxBytes?})`
reads source messages from the named message onward. Both methods
need API 0.6.6 or later. Existing conversation reads are unchanged.

```ts
const page = await ctx.sessions.history.search({
  selection: { sessionIds: [sessionId] },
  query: "approved change",
  limit: 50,
  maxBytes: 65536,
});
// Repeat the same selection and filters with page.nextCursor for the next page.
```

Each call scans at most 256 KiB of host-owned checkpoint bytes and returns at most
200 hits with at most 64 KiB of UTF-8 excerpt text. Each excerpt is at most 4 KiB.
Only user and assistant text parts are returned; reasoning, tools and attachments
are excluded. Hits retain original session/message IDs. `requestId` is included
only where the saved source explicitly records it; absence is unknown correlation,
never a guessed request. Optional inclusive date filters apply to message timestamps.
Bounds use UTC ISO timestamps with zero to three fractional second digits
(milliseconds); finer precision is rejected instead of rounded. `outcome` selects
the session's current completed, failed or cancelled state.

The host does not read every transcript or call an unbounded native-history
backend. Saved messages larger than 64 KiB are skipped within the scan budget and
reported as `coverage: partial` with `oversized_message`. A local session without
a readable checkpoint, or a remote/native-only source without a bounded backend,
returns `coverage: unavailable` and an explicit per-session reason. Consumers must
keep these limits visible and must not present partial coverage as complete recall.
No transcript index, cache or duplicate content authority is created.

Continuation cursors contain only authenticated parser/snapshot metadata, scoped
to the invoking extension, project, selection and filters. Snapshot replacement,
forgery, query changes or host restart cause `stale_history_cursor`; restart the
bounded query. Every page rechecks session access and snapshot identity before
returning text. Closing or cancelling an invocation stops its reads.

## Bounded tool results

The host limits each tool result to 256 KiB of serialized UTF-8, including output,
error details, returned metadata, and shortening metadata. Inputs, ordinary text,
and reasoning are unchanged. Oversized results retain their start and end with an
omitted-byte note. Structured results become text summaries. Saved and synced
conversations retain this bounded view; the host does not archive the discarded middle.

Use `normalizeToolResult` or `normalizeMessageResults` before retaining native
results in a harness. `createToolOutputBuffer()` keeps bounded streaming text;
call `append(delta)` and read `result()` for the current `output` and optional
`resultSummary`. `appendJson(value)` retains the serialized view without allocating
a complete second JSON string. Small values keep their original type when normalized.

`ToolResultSummary` is versioned and carries original byte counts and fingerprints.
Keep it with the result. Never infer shortening from the visible omission text.
`toolOutputFingerprint(part)` compares the original output even after shortening;
for results with `returnDisplay`, it compares that display view. The host applies
`projectToolResultRecovery` to checkpoints and native history before calling recovery,
preserving saved summaries across allowance changes and recovering native-only tails.

`publishConversationChanges(sink, messages)` publishes indexed additions,
replacements, and deletions from an authoritative normalized snapshot. Compose
host metadata first and then call it synchronously. Unchanged messages are not
republished. It does not remove a provider's full-history polling or normalization cost.

These helpers need extension API 0.4.0 or later.

Renderer read callbacks receive an AbortSignal. Forward it through command execution and all child I/O, and do not resolve a load before its children settle. Native renderers declare their refresh dependencies explicitly with extension events and the public `viewDataEvents` references. The host no longer reloads every extension view on unrelated sync changes.

## Deprecated restricted review declaration

The SDK retains the deprecated `ctx.sessions.restricted` types for compatibility.
Prompt Studio hosts do not implement this draft API. Use
`ctx.sessions.submissions` to submit and recover an ordinary review session, and
`ctx.sessions.history` to read bounded, request-correlated text. These sessions
use the chosen harness's usual tool and workspace permissions.

*Updated at: 2026-12-27*
