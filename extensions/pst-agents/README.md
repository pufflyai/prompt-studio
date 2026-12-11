# Persistent Agent

Persistent Agent keeps approved instructions and project memory as you start new Prompt Studio sessions. Use it in a local, single-owner project with an installed, authenticated harness and a ready local workspace. The agent stays on the device where you create it.

Install the extension from the project directory with the path to this package.

```sh
pst extensions add /path/to/extensions/pst-agents
```

Open **Agent** in the project navigation. If this project has no agent, choose **Set up agent**. Give the profile a name and choose its harness and workspace. Write its responsibility and preferences later in **Settings → Instructions (SOUL.md)**. Enter a workspace ID or shorthand to select a workspace outside the recent choices. The saved agent opens directly into **Activity**. Write a task in the rich text composer to start a session. Open its Activity entry to return to the conversation. **Settings** contains Instructions, individual memory cards and routines. Each uses a rich text editor.

Each wake freezes its harness settings, SOUL.md, and MEMORY.md revisions. The task is submitted verbatim. The host supplies the approved instructions and project memory as separate agent-scoped context outside the project tree; repository AGENTS.md discovery and normal permissions still apply. Choose a harness advertising native instruction-file support; unsupported hosts/providers refuse new work before model admission. Select another harness in **Agent settings** to use it on the next wake. Earlier sessions retain their own harness and context. Prompt Studio applies its usual workspace permissions and repository instructions.

Activity includes an **Agent On** switch. Existing agents default On.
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

Keep project facts in MEMORY.md and manage its individual entry cards in **Settings → Memory**. It fits up to 2,200 Unicode code points in NFC-normalized Markdown, including blank lines between entries, with up to 128 entries. An overflowing or stale batch leaves the approved document unchanged. Review the latest saved version before reapplying a stale draft. An entry deleted elsewhere cannot be overwritten by that draft; restoring its content requires explicitly adding a new entry. Typing during a pending save stays in the editor for the next save.

```sh
pst pstdio.agents memory read --agent-id <agent-id>
pst pstdio.agents memory apply --agent-id <agent-id> --expected-revision <revision> \
  --operations '[{"kind":"add","entryId":"tests","content":"Use Bun for focused tests.","provenance":[{"kind":"user-authored"}]}]'
pst pstdio.agents memory history --agent-id <agent-id>
pst pstdio.agents memory rollback --agent-id <agent-id> --expected-revision <revision> --from-revision <older-revision>
```

Use a stable entry ID to replace or remove an entry. Restoring memory creates a new revision and preserves the earlier source references. This increment retains all approved Markdown versions, run receipts, and their referenced assets in the extension’s storage. It has no automatic expiry or per-agent erase. Qualifying retention and deletion requires a public asset-deletion or reachability-collection capability so cleanup can preserve the versions pinned by runs. Session history remains with the host. Store only project knowledge suitable for project storage. Private USER.md requires a host guarantee that protects private data during conversion to a synced project and is disabled in this increment.

## Uncertain wakes

Prompt Studio can lose the response after accepting a task. Open its Activity entry to recover the exact host receipt and session, including while Off. While a response remains uncertain, retrying the unchanged task in its existing composer keeps the same admission key. Do not send another task to bypass an unresolved receipt. A confirmed refusal includes its reason: repair the configuration, then explicitly send the preserved draft again with a fresh key.

Earlier wakes without durable host receipts retain their legacy reconciliation flow. Only those legacy records use the commands below to link a uniquely matching session or abandon a wake proven never submitted.

```sh
pst pstdio.agents runs show --run-id <run-id>
pst pstdio.agents runs reconcile --run-id <run-id> --decision adopt
pst pstdio.agents runs reconcile --run-id <run-id> --decision abandon
```

## Validation

```sh
bun run --cwd extensions/pst-agents test
bun run --cwd extensions/pst-agents typecheck
pst extensions check ./extensions/pst-agents
```

## Daily routines

Open **Settings → Routines → Add routine**. Write a prompt and choose its daily time and timezone. There is no executable or JSON check to configure. The prompt is submitted verbatim with the agent’s separately frozen Instructions and approved memory.

Pause stops future scheduled tasks. Agent Off prevents new manual, scheduled and channel-triggered work while preserving accepted sessions, configuration and history. The host retains durable occurrence identities and receipt-first recovery across reloads. New routines skip an overlapping occurrence by default; the CLI also supports one coalesced continuation.

```sh
pst pstdio.agents routines create --agent-id <agent> \
  --time 09:00 --timezone Europe/Stockholm --prompt 'Review the changes.'
pst pstdio.agents routines list --agent-id <agent>
pst pstdio.agents routines history --routine-id <routine>
```

Earlier saved prompts, configuration revisions and occurrence payloads remain readable. Legacy executable checks are no longer invoked. Already accepted work still recovers from its original receipt and frozen prompt.
An earlier unaccepted routine intent without a verifiable frozen routine revision is refused; the next eligible occurrence can run. Pausing or changing a routine before admission also refuses its pending intent.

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
