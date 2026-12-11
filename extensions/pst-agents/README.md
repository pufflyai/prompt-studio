# Persistent Agent

Persistent Agent keeps approved instructions and project memory as you start new Prompt Studio sessions. Use it in a local, single-owner project with an installed, authenticated harness and a ready local workspace. The agent stays on the device where you create it.

Install the extension from the project directory with the path to this package.

```sh
pst extensions add /path/to/extensions/pst-agents
```

Open **Agent** in the project navigation. If this project has no agent, choose **Set up agent**. Give the profile a name, choose a harness and workspace, and write its responsibility and preferences in **Instructions (SOUL.md)**. Enter a workspace ID or shorthand to select a workspace outside the recent choices. The saved agent opens directly from navigation; edit its settings, instructions, or project memory there. **Wake agent** starts a session with the saved profile and the task you enter. Select a past run to open its conversation in **Sessions**.

Each wake freezes its harness settings, SOUL.md, and MEMORY.md revisions. The task is submitted verbatim. The host supplies the approved instructions and project memory as separate agent-scoped context outside the project tree; repository AGENTS.md discovery and normal permissions still apply. Choose a harness advertising native instruction-file support; unsupported hosts/providers refuse new work before model admission. Select another harness in **Agent settings** to use it on the next wake. Earlier sessions retain their own harness and context. Prompt Studio applies its usual workspace permissions and repository instructions.

The native directory includes an **Agent On** switch. Existing agents default On.
Off prevents new manual, scheduled and channel admissions without deleting settings,
Instructions (SOUL.md), MEMORY.md, run history or sessions. Accepted requests and
reviews may finish and their receipts remain readable. Turn the agent On to resume
new work; missed routine times are skipped. The switch changes only operational
state, preserving the saved configuration and document revisions.

Each project can create one agent. Further creation is refused even while Off or assigned to another device. Earlier multiple profiles, their document revisions and runs remain available through their existing permitted list; none is automatically selected, merged or removed.

## Commands

Use the qualified namespace so the existing `pst agents` harness commands remain available.

```sh
pst pstdio.agents create --name Architect --harness '{"harnessId":"<supported-harness-id>"}' --identity 'Review changes for correctness and maintainability.'
pst pstdio.agents list
pst pstdio.agents show --agent-id <agent-id>
pst pstdio.agents wake --agent-id <agent-id> --key review-2026-12-10 --prompt 'Summarize the current worktree changes.'
pst pstdio.agents runs list --agent-id <agent-id>
```

The optional `--workspace-id` accepts a workspace ID or shorthand. Creation defaults to this project's default workspace. Configuration keeps the saved workspace if you omit it. Read the profile for `configRevision` before using `configure`, or read SOUL.md with `identity read` before using `identity update`.

## Project memory

Keep project facts in MEMORY.md. It fits up to 2,200 Unicode code points in NFC-normalized Markdown, including blank lines between entries, with up to 128 entries. Save a whole batch against the current revision. An overflowing or stale batch leaves the approved document unchanged. In a stale editor, compare your draft with the latest saved memory and select that revision before reapplying your edits. If another editor deleted an entry whose text you changed, choose whether to restore it with your draft or keep the deletion. Clearing an entry that was already deleted requires no further change.

```sh
pst pstdio.agents memory read --agent-id <agent-id>
pst pstdio.agents memory apply --agent-id <agent-id> --expected-revision <revision> \
  --operations '[{"kind":"add","entryId":"tests","content":"Use Bun for focused tests.","provenance":[{"kind":"user-authored"}]}]'
pst pstdio.agents memory history --agent-id <agent-id>
pst pstdio.agents memory rollback --agent-id <agent-id> --expected-revision <revision> --from-revision <older-revision>
```

Use a stable entry ID to replace or remove an entry. Restoring memory creates a new revision and preserves the earlier source references. This increment retains all approved Markdown versions, run receipts, and their referenced assets in the extension’s storage. It has no automatic expiry or per-agent erase. Qualifying retention and deletion requires a public asset-deletion or reachability-collection capability so cleanup can preserve the versions pinned by runs. Session history remains with the host. Store only project knowledge suitable for project storage. Private USER.md requires a host guarantee that protects private data during conversion to a synced project and is disabled in this increment.

## Uncertain wakes

Prompt Studio can lose the response after creating a session. A confirmed refusal includes its reason so you can repair the configuration and wake with a new key. An uncertain run blocks a new wake for that agent until you reconcile it. Reusing the same key with the same task returns the original receipt. A different task requires a different key. Review the run, then link the uniquely matching session when it appears. You can abandon a wake only when the saved receipt confirms that submission never began. Once submission may have reached the host, the run stays blocked until a matching session can be linked.

```sh
pst pstdio.agents runs show --run-id <run-id>
pst pstdio.agents runs reconcile --run-id <run-id> --decision adopt
pst pstdio.agents runs reconcile --run-id <run-id> --decision abandon
```

Legacy uncertain receipts retain their reconciliation flow. New wakes use durable host request receipts for automatic recovery.

## Validation

```sh
bun run --cwd extensions/pst-agents test
bun run --cwd extensions/pst-agents typecheck
pst extensions check ./extensions/pst-agents
```

## Review learned memory

Learning starts off. Open an agent, choose **Learning**, then **Learning settings**. Explicitly select a qualified **Review executor**, check its displayed destination and exact model, and opt in. Completed task excerpts and current project memory go only to that saved choice. The ordinary task harness is unchanged. An unset, changed or unavailable choice cannot start new inference or silently choose another provider. Existing enabled policies without a saved choice also fail closed.

A successfully completed foreground request can reserve one restricted review. The daily limit is 1–10 reviews per agent per UTC day (10 by default). Reviews use an additional model session and may incur model costs. Each review has a 10 minute limit, at most 128 KiB of selected request context and 16 KiB of candidate output.

The host must provide qualified version 1 `sessions.restricted` execution and explicit qualified-target discovery. Without them, reviews show an unavailable reason and no model session starts. Ordinary session permissions and prompt instructions do not satisfy this boundary. Host and native harness qualification is tracked separately in PS-1508; their SDK/host release remains a prerequisite. Follow the selected provider's setup instructions. Agents saves only its opaque qualified identity, safe label, exact model and settings; credentials are not part of this policy.

Each review freezes that owner-approved executor with its source and memory revisions. The host rechecks the native destination policy immediately before launch. A provider configuration change requires a new owner selection for future work. Already accepted review receipts remain recoverable without redirecting work to the new configuration.

Open a pending proposal to read its source message excerpts, reason and complete before/after memory. Choose **Approve proposed memory** or **Reject proposed memory**, then apply. No choice is selected by default. Approval publishes only the exact proposed MEMORY.md revision. A stale memory or learning policy leaves published memory unchanged; reject the stale proposal and request a new reflection. Learning cannot change SOUL.md, harness settings, privileges or routines, and never publishes skills.

Disabling learning fences new admission, cancels queued reviews and requests native cancellation of active reviews. Late output cannot become a pending proposal or update memory under the old policy. An unavailable cancellation remains visible to the dispatcher until acknowledged. Pending proposals expire after 30 days; terminal review files and records are removed after 90 days. Cleanup only selects profiles assigned to the current device. Unapproved memory snapshots cannot be read, restored or listed as approved history and are removed after 30 days. Approved memory and its minimal source provenance follow the normal memory retention policy.

Only the project owner may configure learning or approve or reject memory proposals. Use the verified native owner dashboard for these actions. Ordinary CLI requests cannot perform these writes on the current host. The host must provide verified project-scoped invocation authority (PS-1497); a command source label or a known revision does not grant owner consent.

Read and reflection commands are also available to agents:

```sh
pst pstdio.agents learning policy --agent-id <agent>
pst pstdio.agents learning targets --agent-id <agent> --limit 50
pst pstdio.agents learning list --agent-id <agent>
pst pstdio.agents learning show --proposal-id <proposal>
pst pstdio.agents reflect --agent-id <agent> --run-id <completed-run> --key <reflection-key>
```

`learning targets` returns bounded provider pages; continue with `--cursor` when present. `--harness-id` reads one exact qualified choice. The configure command resolves the current target on the server and rejects a stale or forged identity. Disable learning without changing its saved executor even when that executor is offline.

## Conditional daily routines

Open an agent, select **Routines**, then **Add routine**. Choose a daily `HH:mm`
local time, an IANA timezone such as `Europe/Stockholm`, a task, a fixed check
executable/argument list, and **Skip** or **Keep one continuation** for overlap.
The host owns the minute schedule and durable workers; enable its Agent routines
schedule on the agent's assigned device. No model runs while the check is false
or fails. Pause stops future checks and drops a queued continuation; accepted
host requests remain visible and can be stopped through `runs stop`.

The check receives one JSON line on stdin containing `successfulCheckpoint` and
must write one strict JSON object to stdout:

```json
{"wakeAgent":true,"context":{"changedResources":3},"checkpointCandidate":"position-42"}
```

Only `wakeAgent` is required. Context is retained as occurrence data. The configured
task is submitted verbatim, without embedding check output. The default timeout is 10 seconds (100 ms–30 seconds configurable),
and combined stdout/stderr is capped at 16 KiB. Invalid JSON, nonzero exit,
timeout, output overflow and cancellation create inspectable occurrence results.
They start no model or learning work. Check executables must be deterministic and
must not perform agent inference. Arguments are owner-configured, never shell
interpolation or incoming-message instructions.

```sh
pst pstdio.agents routines create --agent-id <agent> --name Review \
  --time 09:00 --timezone Europe/Stockholm --overlap coalesce \
  --prompt 'Review the changes.' --check '{"command":["check-tool"],"timeoutMs":10000}'
pst pstdio.agents routines list --agent-id <agent>
pst pstdio.agents routines history --routine-id <routine>
pst pstdio.agents runs refresh --run-id <run>
```

Occurrences use routine revision plus UTC timestamp as their identity. Repeated
fall-back local minutes are distinct UTC occurrences; missing spring-forward
minutes do not run. Missed offline times are skipped, with no inferred backlog.
Each dispatcher admits at most 50 due/active routines per minute; remaining due
work is visible as `moreDue` and missed work is skipped on its next evaluation.
One routine may retain one coalesced continuation. Other triggers are skipped,
and a manual task is separately admitted or explicitly refused while busy.

A successful checkpoint is separate from the last evaluated occurrence. Only
`completed` plus `exitCause: completed` on the exact G1 session/request receipt
advances it. Automation completion and a session's latest status do not prove
that request succeeded. The evaluated task, instructions and memory snapshots remain
frozen across lost admission responses and host restarts. Old pre-G1 uncertain
receipts retain their explicit reconciliation workflow.

## Recall and release qualification

`recall --agent-id <agent> --query <text>` searches bounded host-owned saved history,
with optional `--created-from`, `--created-to`, and terminal `--outcome` filters.
Each call resolves at most 50 associated sessions and scans at most 256 KiB of
checkpoint bytes; output is at most 200 hits and 64 KiB of excerpt text. Original
session/message IDs and source session links are retained. Continue with the same
filters and returned `--cursor`. Restart after a stale cursor or host restart.

Coverage is explicit for each selection. Remote/native-only or missing checkpoints
are unavailable; oversized messages are omitted with partial coverage. Request IDs
are included only when the historical source proves them. Agents keeps no transcript
database or copy. Recall remains available while the agent is Off. This capability
requires the separately released PS-1509 host/SDK prerequisite.

This revision requires public extension API 0.6.6, G1 conditional submission admission,
bounded saved-history reads, host-owned instruction snapshots and a supporting native harness.
Candidate source checks do not qualify an older installed host. Publish the
supporting host/SDK and pin a supporting public SDK dependency before releasing
this extension. USER.md and cross-device/shared private knowledge remain gated.

Turning an Agent Off prevents new learning admission. Already accepted restricted reviews remain recoverable and may finish for explicit approval; Off does not cancel them. Fresh inference carries the observed Agent record revision into the host’s atomic admission precondition.
Automatic completion hints ignore sources older than 90 days, so pruning old review records cannot charge another automatic review for the same old task. Explicit reflection uses its own owner-supplied key.
The minute dispatcher catches up foreground receipts even when completion arrives before receipt persistence. Source, cancellation and pending-review work each use durable keyset positions and at most 50 records per page, so failed newest work cannot starve older work. Budget reservation and queued admission compare the current Agent and policy together. Approval also enforces the 30-day proposal expiry before publication, including after offline periods.
