# Persistent Agents

Persistent Agents keeps an approved identity and project memory as you start new Prompt Studio sessions. This prototype supports Codex and OpenCode in a local, single-owner project with a ready default project folder. The agent stays on the device where you create it.

Install the extension from the project directory with the path to this package.

```sh
pst extensions add /path/to/extensions/pst-agents
```

Open **Persistent Agents** in the project navigation and choose **Add agent**. Give the profile a name, choose a harness, and write its responsibility and preferences in **Identity (SOUL.md)**. Open the agent to edit its settings, identity, or project memory. **Wake agent** starts a session with the saved profile and the task you enter. Select a past run to open its conversation in **Sessions**.

Each wake creates a workspace under `.pstdio/extension-storage/pstdio.agents/agent-workspaces/<agent-id>/` in the same checkout. The extension saves the approved `SOUL.md` and `MEMORY.md` there and combines them into `AGENTS.md` for the harness to discover. The task becomes the first user message as entered. Earlier sessions keep their own workspace and selected revisions. Select another harness in **Agent settings** to use it on the next wake. The prototype was checked with Codex and OpenCode. Native instruction limits still apply, including Codex's combined size limit for project instructions.

Each run keeps its workspace so that it can continue using the same files. Delete an agent workspace only when you no longer need to continue its session. Remove these workspaces before uninstalling Persistent Agents. If setup failed for the default workspace, restore access to it before deleting run folders that still exist.

## Commands

Use the qualified namespace so the existing `pst agents` harness commands remain available.

```sh
pst pstdio.agents create --name Architect --harness '{"harnessId":"pstdio.harness-codex.harness.codex"}' --identity 'Review changes for correctness and maintainability.'
pst pstdio.agents list
pst pstdio.agents show --agent-id <agent-id>
pst pstdio.agents wake --agent-id <agent-id> --key review-2026-12-10 --prompt 'Summarize the current worktree changes.'
pst pstdio.agents runs list --agent-id <agent-id>
```

The optional `--workspace-id` accepts the default workspace ID or shorthand. Reconfigure profiles that previously used a separate worktree before waking them. Read the profile for `configRevision` before using `configure`, or read SOUL.md with `identity read` before using `identity update`.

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

The first increment supports manual wakes and linked run history. Production automatic recovery depends on host session-submission receipts. Scheduled routines, learning, and external channel targets are later increments.

## Validation

```sh
bun run --cwd extensions/pst-agents test
bun run --cwd extensions/pst-agents typecheck
pst extensions check ./extensions/pst-agents
```
