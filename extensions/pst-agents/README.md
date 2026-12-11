# Persistent Agents

Persistent Agents keeps an approved identity and project memory as you start new Prompt Studio sessions. Use it in a local, single-owner project with an installed, authenticated harness and a ready local workspace. The agent stays on the device where you create it.

Install the extension from the project directory with the path to this package.

```sh
pst extensions add /path/to/extensions/pst-agents
```

Open **Persistent Agents** in the project navigation and choose **Add agent**. Give the profile a name, choose a harness and workspace, and write its responsibility and preferences in **Identity (SOUL.md)**. Enter a workspace ID or shorthand to select a workspace outside the recent choices. Open the agent to edit its settings, identity, or project memory. **Wake agent** starts a session with the saved profile and the task you enter. Select a past run to open its conversation in **Sessions**.

Each wake freezes its harness settings, SOUL.md, and MEMORY.md revisions. Select another harness in **Agent settings** to use it on the next wake. Earlier sessions retain their own harness and context. Prompt Studio applies its usual workspace permissions and repository instructions.

## Commands

Use the qualified namespace so the existing `pst agents` harness commands remain available.

```sh
pst pstdio.agents create --name Architect --harness '{"harnessId":"pstdio.harness-codex.harness.codex"}' --identity 'Review changes for correctness and maintainability.'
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

Use a stable entry ID to replace or remove an entry. Restoring memory creates a new revision and preserves the earlier source references. Run `history cleanup` periodically to remove identity and project-memory revision records outside the newest 50 revisions or older than 90 days. Cleanup always preserves current approved content and every version pinned by a retained run, including uncertain runs. The result reports the older pinned versions. Run receipts stay indefinitely because removing a wake key could execute an earlier request again. Cleanup uses bounded indexed pages and guarded batches; repeat it if another editor or wake changed the agent while it ran.

```sh
pst pstdio.agents history cleanup --agent-id <agent-id>
pst pstdio.agents delete --agent-id <agent-id> --expected-revision <configRevision>
```

Deletion requires the owning device and the current configuration revision. Resolve uncertain submissions first. It removes the agent from the available list and atomically fences further wakes or edits, then removes unpinned revision records in bounded batches. Every submitted run and its frozen knowledge remain pinned for the entire lifetime of its exact host session, including completed sessions: a host follow-up can resume them at any time. The result reports `deleted: false` and `retainedRuns` while those sessions remain. Repeat the command after removing those exact sessions in Sessions to finish the erase.

Host sessions stay untouched by default. To elect separate, permanent host-session cleanup, pass `--delete-sessions true`. The host serializes session deletion with follow-up admission and refuses active or queued work. Stop or finish that work before retrying; the extension never stops it automatically. If deletion is interrupted, rejected, or its response is lost, the receipts and pins stay until the host confirms the exact session is absent. Workspace files and native harness history follow the host's deletion policy.

```sh
pst pstdio.agents delete --agent-id <agent-id> --expected-revision <configRevision> --delete-sessions true
```

This policy can retain snapshots and payload bytes after an agent erase request. It prevents an idle-status check from racing a native host follow-up. Complete exact-session cleanup to release those pins; physical byte reclamation additionally requires the host collector below.

**Storage qualification:** the supported host collector removes immutable asset bytes only when it can prove that current content, retained sessions, pending saves and recovery no longer reference them. Cleanup and deletion request one page of up to 50 candidates. `assetsCollected` reports a completed sweep and `assetCollection.nextCursor` lets you continue independently of the agent's deletion.

```sh
pst pstdio.agents history collect-assets --cursor <nextCursor>
```

Omit the cursor to start a new sweep. Older hosts have no collection result. If the owner has active transfers or an unverified sync root, the host keeps the bytes and returns the reason.

**Private owner memory:** USER.md remains disabled, including on local single-owner projects. A status check before a save cannot fence Cloud enrollment or prevent already saved assets/provenance from being copied. The current public host has no pre-conversion private-data guard. Local-only owner memory requires that guard and an explicit private-data export/delete decision before any extension bytes sync. Shared or cross-device private memory needs its own qualified capability. Store only project knowledge suitable for project storage.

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
