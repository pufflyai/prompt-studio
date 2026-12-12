# Agents and extension harnesses

Prompt Studio delegates agent work to harness contributions from extensions. The host owns session lifecycle, workspace selection, queueing, permissions, and the complete conversation. Each harness owns its provider protocol and native transcript format.

For the user view, see [Agents and harnesses](../../guides/concepts/0003-agents.md).

## Discovery and identity

[The harness registry](../../../packages/pstdio-api/src/features/harnesses/harness-registry-service.ts) resolves project harnesses from the project's adopted extension catalog snapshot. Host-scoped discovery resolves installed host sources separately. Project handles are cached by catalog snapshot identity; a changed source path alone is not a new adopted project contract.

A harness has a qualified contribution ID, such as `pstdio.harness-claude-code.harness.claude-code`. HTTP callers use IDs returned by `client.agents.info({ project: projectId })`. CLI commands can resolve supported local aliases through their own selection flow. Do not assume a short CLI alias is valid for every SDK endpoint.

Executable availability is checked at runtime. Installing or enabling a harness extension does not install or authenticate the provider's coding-agent executable.

Core has no `agent_configs` table or agent CRUD service. Project/default harness choices and harness parameter defaults are separate from the installed extension source.

## API and CLI

The [agent routes](../../../packages/pstdio-api/src/features/agents/routes.ts) expose:

- Information about available harnesses.
- Executable availability checks.
- Model discovery for a qualified harness ID.

Use [agent CLI commands](../cli/0002-agents.md) to list harnesses and install enabled skills. Setup does not create a core agent configuration or make the first agent a global default.

## Session execution

1. Resolve the selected project's adopted harness contribution.
2. Resolve the session's workspace and execution target.
3. Apply the caller's model and harness parameters under the session selection rules.
4. Start or resume the harness with the complete conversation baseline and event sink.
5. Apply provider output to the host's conversation owner before publishing it.
6. Track the harness completion result and update lifecycle state through the session service.

Local harnesses receive a working directory. Remote-capable harnesses consume the workspace provider's execution target and may operate without a local path. A missing remote target must not silently fall back to the host's filesystem.

The harness's `done` and `stop` contracts own completion and cancellation. Do not infer completion from a rendered message part, a closed delivery buffer, or a frontend timeout.

Tool approvals use `HarnessStartInput.approvals`. The host passes it on every turn, including a session's first, and providers that report the `Approvals` capability send permission prompts through it.

When a harness cannot continue without the person, it asks through the host question channel on `HarnessStartInput.questions`. The host sets the session to `awaiting_input` while an ask is open and resolves the ask with the answer, so the same run finishes the turn. Waiting for the agent's own background work is not a question: that session is still working and stays `in_progress`. Status stays host-owned; see [session status lifecycle](0019-session-status-lifecycle.md).

Some providers keep a run open after a turn ends, because a background command or subagent can wake the agent again. Such a provider reports turns through `HarnessStartInput.turns`: `idle({ backgroundTasks })` when a turn ends with tasks still running, and `busy()` when the next turn starts. The session stays `in_progress` and the host publishes the state as an `/idle_turn` conversation patch: the task list while idle, `null` when busy or when the run ends. Streams that connect during an idle turn receive it too. The state is not synced to other devices. While a turn is idle, the host delivers the oldest queued follow-up to the run through `HarnessSession.steer` whenever the turn becomes idle or the queue changes. One request goes in per turn. A request that needs other model or thinking settings waits for the next run, and later requests stay behind it until it is edited, moved, or removed. An open question or approval holds delivery until the next idle turn. Runs started by harness commands do not receive the channel, because they cannot take steered input.

Idle-turn state coordinates execution and queued delivery silently. The conversation viewer does not render it as a notice or show system status text from live or saved history. Claude's provider-generated task wake-ups are also excluded from conversation history. Real replies, native command answers, tool results, errors, and usage remain available; native command answers use the tool role.

Structured answers may include `QuestionResponse.callId`, which selects the question's tool-use ID. The host leaves other asks open. Providers with their own live question protocol can implement `HarnessSession.replyQuestion`; the host waits for that callback to accept the answer without starting a new run. A rejected reply leaves the current owner intact. Providers without that callback finish their current run before the host resumes a visible pending question. Their resume method validates recovered questions. Ordinary active and queued sessions reject stale structured answers.

Providers reject stale or declined answers with `HarnessQuestionReplyError`, an Error with `questionRejected: true`. Those replies return HTTP 400. Other failures follow the host's normal server error handling.

An answer delivered in place carries answers only. The host refuses files on such a follow-up with HTTP 400 and leaves the question open, so the files are not lost. The person answers first and sends the files in a new message.

### Persistent worker cleanup

`HarnessProvider.dispose(ctx)` is an optional public cleanup callback for workers and connections that stay alive across turns. Finishing a turn does not call it. The host calls it once for each context scope that used the provider. `ctx.projectId` identifies a project scope; an absent project ID identifies host-scoped discovery. A provider must release only resources from that scope.

The host imports each extension source once per version. The version covers the manifest, the modules the entry imports, and the installed dependencies. Runtime refreshes, source reloads, workspace changes, and webview builds reuse the import of an unchanged source, so its workers keep running. A provider handle is retired only when its source version or definition changes, or when the provider is removed. Retiring a handle stops its workers, including running turns. Disabling a provider in one project releases that project's resources even without another prompt. Replacement workers wait for earlier cleanup. Host shutdown awaits cleanup before closing storage. Retired handles reject new provider calls.

The callback must stop pending startup and active work, settle active runs' `done` promises, and wait for owned resources to terminate. It must preserve native conversation history. Providers may be used again in a later host lifecycle and must allow fresh resources then. A cleanup failure is reported without skipping other providers' cleanup. Once cleanup settles, later harness lookups can create a replacement. If the extension's backend worker stops while `dispose` runs, such as when another project adopts an upgraded source, cleanup counts as finished once that worker and its process tree have stopped. A stop that fails is a cleanup failure.

## Provider protocols

| Extension | Provider integration |
| --- | --- |
| [Claude Code](../../../extensions/harness-claude-code) | Child-process streaming; `AskUserQuestion` asks through the host question channel, and other tool requests use the approval channel when the host provides one; stdin stays open across turns so background tasks keep running, and the run ends when a turn finishes with no task left; resume uses the provider session identity and the complete saved baseline. |
| [OpenCode](../../../extensions/harness-open-code) | Provider HTTP/session API and transcript snapshots; the adapter converts model strings to provider-specific payloads. |
| [Codex](../../../extensions/harness-codex) | Provider events and native rollout reconciliation; provider-specific message formats stay in the harness. |

Provider source and tests define supported flags and transcript formats. Core must not parse a provider's private session file or duplicate its model conversion logic.

### Live question replies

A running harness can provide `HarnessSession.replyQuestion(response)`. The follow-up endpoint passes structured answers to that live callback without replacing the conversation owner, stopping the process, or starting another turn. A rejected callback returns a conversation error. Harnesses without the callback keep receiving `questionResponse` through their existing resume path.

`QuestionResponse.callId` identifies the question tool call when the client has that identity. The shared composer carries it through explicit submission. Each harness owns provider request IDs and maps ordered answers to its provider's question IDs.

See [first-party native harness commands](../extensions/0016-native-harnesses.md) for provider mappings and native version requirements.

Codex uses the [app-server stdio protocol](https://learn.chatgpt.com/docs/app-server), with experimental API access and `default_mode_request_user_input` enabled. Its harness translates `item/tool/requestUserInput` into the shared question tool and sends answers to the original server request. The protocol uses `serverRequest/resolved` for both replies and cleanup. The harness confirms the matching call ID and answers in the native transcript before reporting delivery, as described in [ADR 0052](../../adrs/0052-temporary-codex-question-delivery-confirmation.md). Native turn completion owns the run result; the harness settles reply confirmation and retains the worker for follow-ups. An empty shared answer list skips all questions. Codex sends an empty native answers map to the original request and confirms that empty map in the transcript.

Reloading the browser keeps the live question channel open. Native thread snapshots and saved checkpoints preserve question identities and readable answers. Cancelling or losing the process closes pending requests; a later reply reports that the request is unavailable. A process restart cannot restore an old stdio request. Normal follow-ups reuse the worker. After process loss, the harness reads and resumes the recorded thread, and blocks new execution until any unresolved native turn reaches a terminal state. Extension lifecycle cleanup owns worker disposal.

Codex async questions arrive as `agentMessage` items with `delivery: "async"` and structured questions. The harness keeps them as pending shared question parts. Live answers use `turn/steer` with the current thread and expected turn ID. The question becomes answered only after Codex accepts the request. If the original turn has ended, the harness resumes the same thread and sends the answer in a new turn. These questions remain pending in conversation history until answered or skipped. Native user messages from steering also enter the live history, so recovery preserves the boundary between work before the answer and the final response.

Each shared question has a chat bubble showing the question and its first offered option. The bubble does not send an answer. Async questions leave the message draft visible until the person clicks a bubble. Clicking opens that exact question in the existing composer and selects the offered defaults. Sending remains explicit; free-text questions still require text. Back to message restores the ordinary draft and attachments. An explicitly opened question can temporarily replace a plan decision; closing or answering it restores the decision. Blocking questions open directly. Accepted answer and skip bubbles remain visible and read-only. The the live Canvas designs define these states.

Codex `imageView` items become shared `view_image` tool parts. On completion, the harness captures the file as an image output with its source path and data URL. Relative paths use the session directory. The existing conversation snapshot keeps the bytes, so a later reload does not require the source file. Native recovery can capture files that still exist; saved conversation images win when reconciling history. The harness drains image publication before completing a turn and reports failure if message publication fails.

Chat resolves local Markdown image references against the preceding captured image, using the host's canonical file link to match relative and absolute paths. Each text part keeps the capture available at its position in history. A later capture of the same path does not replace an earlier preview. Without a captured image, the optional `ChatLinkHandler.resolveImageSource` loads through the host. The dashboard uses the conversation workspace's file API and its existing path rules. Returned URLs still pass the shared image URL policy. Missing or unsupported images keep their alt text.

Claude Code has no live reply callback. Its harness sends each `AskUserQuestion` permission request to the host question channel and keeps reading Claude's output while the ask is open. It replies `allow` with the answers in `updatedInput.answers`, keyed by question text, with several choices joined by `, `. Claude accepts a typed answer that is none of its options, so the shared question part offers **Other**. A skip is a `deny` without interrupt: Claude gets the skip note as the tool result and continues the same turn. A deny with interrupt would make Claude replace the note and exit 1. The chat shows Claude's own result text for an answered or skipped question, both live and after reload. A question that Claude can no longer take an answer for is closed as "no longer available": when the session is stopped or Claude exits with the ask still open, and when a resumed run finds one left by the previous process. Stop closes it before the host closes the conversation. A resume starts a new Claude process, so an answer to such a question reaches Claude as the follow-up prompt.

## Conversation ownership

The active `SessionConversation` owns the complete materialized message array. Harness patches update it before subscribers receive them. The bounded event log is only a delivery mechanism.

Resume initializes the conversation before accepting offset-based patches. Snapshot providers reconcile against the current owner. During recovery, the saved conversation wins disagreements and native history fills gaps. If a harness cannot pair the sources, the host continues from saved history; if the saved file is unreadable, it uses native history. The unchanged sources remain available for diagnostics. Reconciliation does not block resume.

See [sessions](0020-sessions.md) and [history ordering](../../lessons-learned/0008-follow-up-message-ordering-in-claude-code-sessions.md) for initialization, checkpoints, reconnects, and stale-run guards.

### OpenCode snapshot recovery

OpenCode owns provider messages and deletions. Each poll reads the current saved conversation and preserves host attachments and generated errors when their turn is identifiable. If repeated prompts lack stable IDs, the adapter retains uncertain saved turns separately and still publishes fresh provider output. It never assigns an attachment to a guessed owner. Retained IDs are disambiguated when they collide with positional provider IDs. Repeating the same snapshot does not add more copies.

This recovery logs one warning per running turn. It does not raise a reconciliation banner or abort OpenCode. Native provider messages still decide whether a turn completed or failed, so a retained error from an earlier turn cannot fail the current one. The same rule applies to start, resume, reattach, and question replies.

Host-channel answers with a pending question tool part return success only after that part receives its result. The host waits outside the scheduling lock and rejects repeated structured answers after the live ask has been consumed. This keeps the question form closed during provider delivery and prevents a duplicate answer from starting another turn. Harnesses using the public question channel without tool parts keep the existing handoff behavior.

## Planner workflows

Planner's `start-work` creates a ticket workspace and starts the implementation session. Agents record hand-ins and reviews as `implementation` and `review` entries in the ticket's Activity and set the ticket status themselves. A session finishing does not prove that implementation or review succeeded.

See [Starting work](../../../extensions/pstdio-planner/docs/0002-starting-work.md). Core session hooks must not recreate removed ticket or workspace attempt-status APIs.

## Rules

- Import harness contracts through the public SDK when authoring an extension.
- Keep provider IDs, session IDs, and Prompt Studio session IDs distinct.
- Keep provider credentials inside the declared connection or provider boundary.
- Install skills through the harness's declared layout; respect existing user-owned files.
- Route lifecycle changes through the session service so persistence, sync, and hooks agree.
