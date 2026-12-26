# Session Queue

The scheduler persists accepted requests so they can survive a restart and wait for workspace setup. Independent sessions can run at the same time. There is no global session limit or device workspace limit.

## Product Contract

1. A new session can start as soon as its workspace is ready. A waiting session is visible as `queued`.
2. A follow-up behind an active turn returns `follow_up.status: queued` while the session stays `in_progress`. Ordinary follow-ups run in the order saved for that session.
3. The queue preserves prompts, settings and attachment references. Stopping an active run leaves pending follow-ups available without replaying them automatically.
4. Cancelling a session before dispatch removes its undelivered request. A queued session has no running process to stop.

## Architecture

Creation, follow-ups and ticket attempts persist a request in `session_queue_entries`. The scheduler claims eligible work and starts or resumes the runtime. An unready workspace does not prevent other sessions from starting. Workspace changes, turn completion and startup recovery trigger further drains.

## Queue Ownership

Queued sessions are scheduler-owned. A queued session must have a matching `session_queue_entries` row containing the prompt, request kind, optional question response payload, and dispatch claim metadata.

The queue entry is the durable intent to run the session. The session row is the durable UI and lifecycle record.

Native live input is an explicit alternative to a normal next-turn request. `POST /sessions/{id}/steer` captures an expected active run and inserts its delivery evidence already held from dispatch. It never falls back to starting or queuing another turn. Rejected new input is removed; uncertain input stays held and cannot replay automatically. See [saved requests and explicit live input](#saved-requests-and-explicit-live-input) for the shared delivery rules and [CLI usage](../cli/0006-sessions.md#steer-active-work).

## Dispatch Safety

Session creation saves the initial prompt, model, options, and attachment references before returning. Both REST and
extension commands return the session while the host starts the harness. Startup errors update that session. The saved
request lets startup recovery retry a launch interrupted before harness acceptance.

Queue dispatch keeps the claimed entry while resolving the harness and waiting for its
workspace. Entries without attachments are removed only when start or resume accepts
the run. Retryable workspace readiness failures release the claim and keep the prompt
queued for the next drain. Attachment entries retain their existing transcript guard.

### Workspace readiness

`workspaceSessionReadiness` (`features/workspaces/workspace-session-readiness.ts`) is the one rule
for whether a session may start in its workspace. It returns:

- `ready`: no workspace, or the provider state is `ready`.
- `wait`: the workspace is still initializing, the provider is `provisioning` or
  `provider_missing`, or the provider error is retryable. A failed `archiving` or `deleting`
  operation is retryable, so it waits.
- `fail`: setup failed, or the provider state is not ready and will not recover on its own.

The drain and the spawn gate (`ensureWorkspaceReady`) both read it. The drain leaves a `wait`
entry pending and does not claim it. The workspace `set` event, watched by
`watchSessionQueueReadiness`, drains again when the workspace changes. A `fail` entry is
dispatched so the spawn gate records the failure on the session. Because both gates share the
rule, the drain never claims work that the spawn gate would release again, which used to retry
the same entry in a tight loop.

A drain waits for startup and durable queue cleanup after releasing the scheduling lock.
One app-owned lifecycle tracks every drain, including workspace readiness and turn
completion. Shutdown stops accepting new drains, unsubscribes
from workspace changes, and waits for all active drains before closing storage. New work
stays in the durable queue for the next app instance. Shutdown cannot close the database during dispatch.

Queue claiming is intentionally two phase:

1. The scheduler claims a queued session by moving the session to `in_progress` and setting `dispatch_started_at` on the queue entry.
2. The scheduler starts or resumes the agent runtime.
3. After the runtime dispatch boundary is crossed, the scheduler removes the queue entry.

This avoids losing accepted work if the API crashes after claiming but before dispatching. On startup, claimed entries without an in-memory runtime are reset to `queued` and drained again.

## Startup Ordering

Queue recovery must run before orphaned `in_progress` recovery. Otherwise, a claimed-but-not-dispatched queued session can be mistaken for a stale running session and marked `disconnected`.

Startup order:

1. Recover queued sessions and reset stale dispatch claims.
2. Drain eligible queued sessions.
3. Resolve unrelated orphaned `in_progress` sessions.

## Follow-Ups

Follow-up requests use the same scheduler path as new sessions. Enter and the composer button accept ordinary messages while a turn runs. A nonempty composer shows Queue message; an empty composer retains Stop Response. The composer clears its text and attachments when the message enters the conversation. A failed message stays there as unsent. Close returns its text and attachments to the composer.

When a follow-up is accepted but queued:

1. A session waiting for dispatch becomes `queued`. An active session keeps its current status while its next messages wait.
2. The follow-up prompt is persisted in the queue entry.
3. Conversation hydration includes the queued user prompt before the queued status banner.
4. The dashboard clears the composer when the message enters the conversation and keeps sending locked until the request settles. After acceptance, it hydrates the durable queue. It does not keep a separate client queue.

Question responses resume the waiting turn directly. Waiting for the turn to finish before delivering the answer would deadlock the session.

## Planner Ticket Attempts

Planner ticket attempt sessions are not created until workspace setup succeeds.
Worktree setup and pre-worktree hooks run before the scheduler can accept the
session. If setup fails, the host workspace records `setup_error` and no queued
session is created.

This keeps planner ticket attempt state consistent: a failed workspace setup
cannot leave behind a queued agent run for a workspace that is not ready.

## Dashboard Responsibilities

The dashboard treats `queued` as an accepted-but-not-running state:

- Session badges show queued status.
- The chat shows the queued prompt and a queued-session banner.
- Runtime controls that require a process handle are disabled.
- Queued follow-ups trigger hydration/reconnect so the persisted queued prompt replaces optimistic state.

## Rules

1. All session starts and follow-ups must go through the scheduler.
2. Queued sessions must always have durable queue entries.
3. Do not delete a queue entry before the runtime dispatch boundary is crossed.
4. Startup recovery must reset stale dispatch claims before orphan recovery.
5. Question responses must not be queued behind the turn waiting for the answer.
6. Dashboard chat must preserve queued prompts until persisted history replaces optimistic state.

Queued follow-up removal deletes only entries whose dispatch marker is still empty, in one conditional database statement. Once the scheduler claims an entry, client removal returns false and leaves scheduler-owned state intact.

At startup, a dispatch marker without a live runtime is recovered before orphan-session reattachment, even when the provider supports reattachment. An old provider session ID does not prove that the newly claimed prompt was delivered. Recovery retries the durable prompt. As with any crash between provider acceptance and local acknowledgement, delivery is at least once: the provider may see the prompt again. Sessions without a claimed queue entry still use normal provider reattachment.

## Saved requests and explicit live input

Each entry owns its prompt, model, complete resolved harness parameters, and attachment references. A nullable model means the provider default. Legacy entries snapshot the session selection once during migration. Later session selections do not change saved requests. Dispatch reads the saved request again under the scheduler lock.

A queue position is a slot. A random revision identifies each request payload, including identical prompts. Editing and combining change revisions. Reordering moves the payload and its revision together in one transaction. Dashboard operations carry revision preconditions. Older execution hosts can change revisions during a reorder, so a subsequent gesture captured before an older host acknowledges the move may need to be retried. Combining requires two pending ordinary follow-ups in one session with matching model and all parameters. It joins their text in queue order with a blank line, retains the target slot, deduplicates target-first attachments, and removes the source atomically. There is no item limit.

Explicit steering uses the active harness handle's optional live-input capability. The host reserves one revision and captures its run owner under scheduler coordination. It keeps a control invocation open until delivery settles, while provider I/O runs outside the global scheduler lock. Questions and approvals block steering. Different saved execution settings require a future turn.

Before provider I/O, the host persists a delivery identity and run identity on the request. Definite rejection releases it. Acceptance removes the request only after a correlated user message is checkpointed. Uncertain delivery stays visible, protects its attachments, and cannot drain, mutate, or replay automatically. Recovery requires positive correlated history evidence.

The dashboard shows live input as a sent conversation message immediately. The pending request keeps its submitted content until the durable handoff or confirmed message takes over. Queue removal alone does not clear that optimistic message. A definite rejection restores the saved queue row. Uncertain input stays visible without a delivery notice, including after reload; it is never sent again automatically.

The harness emits one user message with the host delivery identity before returning acceptance. Native history preserves that identity so recovery can match the delivery after a restart. A transport failure does not prove rejection. Stopping and resuming a process is a separate operation and does not implement steering.

## Recoverable extension admission

Extension API 0.6.6 adds [session submission receipts](../extensions/0003-command-and-process-api.md#recover-a-session-submission). Their metadata lives in `session_submissions`; prompt and attachments continue to use `session_queue_entries`, and transcript bytes stay in file storage. The receipt and queue row share one transaction. New-session admission also saves the workspace association in that transaction. Keys are owner/extension/project scoped and fingerprint the validated input.

The stable request identity is the existing `${sessionId}:${queuePosition}` sender identity. Dispatch marks the matching receipt running. Checkpoint publication records only assistant IDs following that request's attributed user message, stopping at the next user message. Terminal session transitions save request status and exit cause in their transaction. Queue cleanup cannot erase a terminal receipt. Initial submissions and continuations enter the durable scheduler queue, except a continuation with `steer: true` that the running execution can take. That submission's receipt joins the running request: it records the request's queue position, and the held steering row records the same position as `requestPosition`, so the delivered message, its replies, status and checkpoint finish belong to that request, also after restart recovery. If the provider refuses the input, the held row becomes a queued follow-up and the receipt moves to its position.

Live keys last as long as their session; session deletion clears output IDs and starts a 90-day no-content tombstone window. Reads opportunistically delete expired tombstones for their exact owner/extension/project scope. Project deletion cascades receipt metadata. Existing create and follow-up APIs keep their behavior.

*Updated at: 2026-12-17*
