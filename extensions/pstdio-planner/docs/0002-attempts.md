# Attempts

An attempt is one implementation variant of a ticket. An agent works in a Git worktree when the project has a usable Git commit, or directly in the existing project folder otherwise. It keeps the ticket's progress current. Reviews are optional evidence, and you decide what to do with the finished work. Most tickets need one attempt; corrections continue in the same workspace and conversation.

## Words used on this page

A workspace is a place where work on a project happens. The project folder is one workspace. Prompt Studio can create more.

A Git worktree is a second checkout of your repository in its own folder, on its own branch. An agent can change files there without touching your project folder.

A revision is one version of the work that the implementing agent hands in. An attempt can have several revisions when a reviewer asks for changes.

## Before you start

A managed attempt needs:

- A project opened from a local folder. Git is optional.
- An agent, such as [Claude Code](../../harness-claude-code/README.md), [Codex](../../harness-codex/README.md), or [OpenCode](../../harness-open-code/README.md).
- Core resource Activity stores implementation and independent review outcomes on the ticket. Reports is needed only to read or migrate historical report evidence.

Without Git, without an initial commit, or when Git is unavailable, Planner starts the attempt in the existing project workspace. The session is linked to the ticket and its own Planner attempt ID. No extra workspace record is created. Folder attempts share the project files, so Planner permits only one implementation writer at a time. The Auto Build supervisor only dispatches work and does not count as an implementation writer.

## Workspaces on a ticket

The **Workspaces** section of a ticket lists only workspaces explicitly linked to it. The project folder appears as **Project folder** only when linked. Tickets without linked workspaces hide this section. Archiving a ticket never removes the project folder.

When the project can create workspaces, the section shows **Create workspace**. It opens a form where you choose a workspace type, called a provider, and fill in its options. The new workspace is linked to the ticket, even while a remote environment is still starting. Creating a workspace does not start an agent. A plain folder or a remote project with no provider shows no create action.

To link an existing workspace or session to a ticket, use [`pst pstdio.planner link`](0004-cli.md#link-workspaces-and-sessions).

## Run an attempt

Open a ticket and choose **Implement ticket** from its actions menu. Pick the agent and the branch to start from. From a terminal, run:

```sh
pst pstdio.planner run-attempt --ticket PS-12
```

Planner then does the following:

1. It checks that the ticket can start. See [Dependencies](#dependencies).
2. If the ticket already has one attempt, or a selected one, Planner asks that implementation owner to continue in its workspace and conversation. Choose **Explore another implementation variant** (`--new-variant`) only when another approach is useful.
3. Otherwise it creates a Git worktree from the chosen commit, or reuses the project workspace when there is no Git base, and starts a ticket-linked implementation session there.
4. The implementation agent updates the ticket status as it starts, blocks, resumes, and hands off its work. It finds the current status IDs with `pst pstdio.planner ticket-status read` and `implementation-policy`. A person can change the status at any time.
5. When the agent finishes, it runs the configured adversarial review, publishes an implementation Activity entry, and records the commit with `submit-revision`. Planner checks that the Activity entry and the latest commit belong to this workspace, then records a new revision.
6. An extra review is optional. It starts when someone chooses **Run review** from the workspace's actions menu, or runs `pst pstdio.planner run-review --workspace-id <workspace> --expected-revision <number>`. The reviewer publishes a review Activity entry and submits a verdict. A verdict is evidence about that commit. It does not change the ticket status, resume the implementation, or ask for a merge.

Planner does not merge work. Merging, delivering, and moving the ticket to a completed status are your decisions, or the implementation agent's when its task requires it.

Folder attempts record validation and completion evidence in ticket Activity and update ticket progress. They have no Git revisions, stacks, PR or merge step. Read their history with `pst pstdio.planner read-attempt-history --attempt-id <attempt-id>`, and use `--attempt-id` for selection, reconciliation, repairs and human requests. An explicit unavailable Git base is an error rather than a request to change modes. Folder dependencies wait for completed prerequisite tickets and any pending human decisions; Git-backed dependency work must still retain its commit evidence.

If two implementation sessions are already running in the project, Implement ticket does not start another one. To change the limit, open **Settings → Project Planner → Workflow & automation**, set **Maximum in-progress tickets**, and select **Save changes**.

`pst pstdio.planner implement-ticket` is a lighter option. It starts one agent session with the implement-ticket prompt. The agent updates the ticket status itself. It does not create a worktree, a managed attempt, or a review.

## Recover a missing workspace

Run the same `run-attempt --ticket <ticket>` command after explicitly deciding to resume. When the selected attempt's workspace is unavailable, Planner creates a managed continuation from its surviving branch, submitted commit, saved event commit, or available base. Its new owner receives the previous session, revisions, Activity evidence, historical report references and linked PRs. Historical revisions and review verdicts stay on the old attempt; they do not approve the continuation. The new owner validates recovered code and submits a fresh revision.

This manual command works with Auto Build disabled. It can resume work that was previously stopped, but a new stop or a running owner prevents recovery. Planner rechecks capacity, dependencies, pending input and workspace availability before launching. An intact workspace keeps its original owner and conversation. A linked audit workspace with a live session is not adopted or reassigned by recovery.

## Auto Build

Auto Build uses a supervisor to query work with `pst pstdio.planner next-tickets` and dispatch matching tickets through the same readiness checks as manual implementation. It reuses stopped implementation owners when they can continue, assigns changed-stack repair in their existing workspaces, and asks owners to repair PR conflicts or failed CI. It does not approve or merge PRs.

Submitted revisions can provide dependency bases without a review verdict. With **Require merged dependencies** on, children wait until dependency code is in the target branch. Missing, ambiguous, actively replaced, and review-blocked dependencies still wait. Independent dependency branches can be combined when their changes merge cleanly. Independent tickets can run together up to the implementation session limit. Stop prevents future prompts and dispatches while running work continues.

See [Auto Build](0007-auto-build.md) for scope filters, recovery, CLI commands, and settings.

## Dependencies

A ticket can depend on other tickets. Set dependencies with `--depends-on` on [`pst pstdio.planner create-ticket` and `pst pstdio.planner update-ticket`](0004-cli.md#dependencies).

Before an attempt starts, Planner checks every ticket the ticket depends on, directly or through other tickets:

- Completed statuses describe ticket completion. Choose them in Planner's workflow settings: open **Settings → Project Planner → Workflow & automation**. Selections use status IDs, so renaming or reordering columns keeps them. A completed status does not prove that a managed dependency's code reached the chosen base. Planner checks whether that base contains the submitted commit or its recorded merge commit. A completed manual task with no managed attempt needs no Git integration.
- When all dependency code is integrated, the attempt starts from the commit you chose, or from the project folder's current commit.
- An unfinished dependency needs exactly one submitted attempt, or the attempt selected for that ticket. A review verdict is not required. Retired attempts and attempts whose owner is still running cannot supply a dependency commit. The new attempt starts from a dependency tip that contains all required code and the chosen base. Otherwise, Planner combines the submitted branches into an attempt base without changing the target branch. If those branches conflict, the implementation owner starts from a clean base and reconciles them in its assigned workspace.
- If a dependency has no submitted or selected attempt yet, Implement ticket cannot start.

When Implement ticket cannot start, its dialog and command show the blocker and the next step. A missing dependency, a dependency loop, or ambiguous attempts also ask a person to fix the ticket graph or choose an attempt. Implement ticket also refuses a second start while another start for the same ticket is still running. `attempt-readiness` returns a structured `reason` for agents and the CLI.

## Updating a dependency stack

An upstream revision can change after a child starts. The child must contain the current selected dependency commits before submitting another revision. Planner checks actual Git ancestry at submission and again before recording it. A changed HEAD, changed dependency base, detached implementation session, or concurrent revision write causes submission to fail with a retry instruction.

Use the same implementation owner and workspace:

```sh
pst pstdio.planner update-stack --workspace-id <workspace> --implementation-session-id <owner> --expected-head-sha <head>
```

The command requires committed changes and no other live workspace session. It integrates the current dependency base with a Git merge so existing published history remains intact. If the merge conflicts, resolve and commit it, then retry. Run the affected checks, publish a fresh implementation Activity entry, and submit the exact resulting HEAD with `--expected-revision <last-revision-number>`. Updating the base does not submit or validate a revision by itself.

Git conflicts are the implementation owner's work. It must preserve the required behavior from both sides, reconcile the files, commit the resolution, and validate. Planner does not create a review request for conflicting code. Ask for review input only when features, concepts, requirements, plans, or architecture conflict and the existing instructions cannot decide the intended behavior. When dependency branches need reconciliation, the recorded base stays on the original clean commit and the submitted revision includes the dependency integration and resolution. Submission checks that its HEAD contains every required dependency commit. Describe those prerequisite changes in the implementation entry.

An attempt with no submitted revision can also need this repair. Keep its existing workspace and implementation owner, commit any work in progress, and run `update-stack`. This is authorized dependency integration; it does not approve work, merge into the delivery target, or mark prerequisites Done. The assigned branch is where the agent edits. The dependency base supplies prerequisite code. The delivery target is the branch where reviewed work will eventually be merged.

A prerequisite can also reach the target outside Planner, for example by rebasing its submitted revision and merging the rebased branch locally with `git merge --no-ff`. Its old submitted commit is then not an ancestor of the target, so dependents would keep stacking on it. Record the delivery once:

```sh
pst pstdio.planner record-delivery --ticket <prerequisite> --rebased-sha <rebased-head> --merge-sha <merge-commit> --target <branch>
```

Planner checks that the merge commit is reachable from the target branch and merges the rebased revision as a non-first parent. It then applies the submitted revision's own changes (from its recorded base to its head) to the target, and the result must equal the merge commit's tree exactly. When that base is a prerequisite's latest submitted revision that is not on the target yet, or Planner's combined commit of several prerequisites, Planner applies those prerequisites' changes first, and so on down the stack. A superseded or already delivered base is not replayed, so code from a superseded revision is refused. Merging the rebased revision into the target must also give that exact tree, so the recorded rebased revision carries the submitted changes and nothing else. Like a plain merge, the record also covers each prerequisite in that stack and prerequisites that `update-stack` merged into one of those revisions, even where the ticket's reviewed changes rework their code. When one merge delivers a stack, record the topmost ticket; its prerequisites are recorded with it. If a prerequisite's changes no longer apply to the target, the error names it: record its own delivery first if it was merged earlier, otherwise submit the rebased revision for review. Planner replays each submitted revision as one patch, so it can refuse a delivery that a commit-by-commit rebase applied cleanly, such as a heavy edit followed by a rename; submit the rebased revision for review in that case. The command needs Git 2.40 or later. No pull request or review verdict is needed, because the delivered tree must equal the submitted code. People and agents can record a delivery; scheduled and automated runs cannot. When conflict resolution in the rebase or the merge changed the reviewed patch, the command refuses: submit the rebased revision for review instead. Once recorded, `attempt-readiness` and `update-stack` treat the prerequisite as integrated, so a dependent workspace can move its base to the target without replaying the old branch. Dependency links stay unchanged.

Answering a review request does not change Git. After an answer, the owner must check the actual files and dependency commits. If the same missing-code blocker remains, repair the stack before resuming implementation rather than repeating the request.

For a root ticket deliberately moved to another target branch, pass `--base <target-branch>` to align its recorded base. Dependencies whose code is absent still determine a dependent ticket's base; this option cannot bypass them.

A revision identifies both its base and HEAD. Correcting a recorded base can create a fresh revision with the same HEAD and a fresh report; prior review evidence remains on the original base/HEAD pair. Even retrying an existing submission rechecks current dependency ancestry.

An owner can submit a later correction after a passed review. Earlier review evidence stays attached to its original commit. Attempts no longer store a workflow state. The optional `--expected-attempt-state` parameter is deprecated in 0.44 and removed in 0.45. It is accepted but ignored; ownership, exact HEAD, and `--expected-revision` protect submission. Review requests also ignore it; use the workspace owner and `--revision` guard instead. No extra mandatory managed review is introduced by stack repair. A live implementation owner cannot supply a dependency revision while replacing that work.

## Who sets the ticket status

The implementation agent keeps its ticket's status current, and a person can override it. Planner does not move tickets when attempts start, sessions stop, revisions are submitted, or reviews finish. The [implement-ticket skill](../skills/implement-ticket/SKILL.md) tells the agent which status changes to make.

Planner's workflow settings choose which statuses count as completed, blocked, and active, and which status a merge moves a ticket to. Empty selections turn off only the matching feature. Attempt readiness waits for open or unreadable requests on the target and all its prerequisites, including completed ones. Automation extensions, including Auto build, must use `attempt-readiness` before `run-attempt`. A manual or stale tag alone does not block launch. The flag clears when a person or an agent answers or cancels the last open request. Automations cannot answer or cancel requests. See [Review requests](0006-review-requests.md).

## When a session disconnects

If an implementation session disconnects or its run is lost, Planner resumes it once in the same conversation. If a review session disconnects, Planner starts one new review. If a session disconnects a second time, Planner blocks only that attempt and asks a person for input. A session that a person stopped stays stopped.

Planner checks for disconnects when someone runs `pst pstdio.planner reconcile-attempt --workspace-id <workspace>`. Use `pst pstdio.planner repair-attempt` to ask the current owner to continue a correction. It checks the workspace HEAD and owner. A live owner receives a queued follow-up; queueing does not move the branch to another writer.

## Use attempts from another extension

Extensions and agents drive attempts through Planner's commands. Each ID below is short for `pstdio.planner.command.<id>`. All of them except `workspace-activity` also run from the CLI. Run `pst pstdio.planner <id> --help` to see their parameters.

| Command                 | What it does                                                                     |
| ----------------------- | -------------------------------------------------------------------------------- |
| `attempt-readiness`     | Checks whether a ticket can start and which commit it would start from.          |
| `run-attempt`           | Creates the worktree and starts the implementation session.                      |
| `submit-revision`       | Records a committed revision with its implementation Activity entry.                     |
| `submit-change-request` | Deprecated. Use `submit-revision`. Its result includes an evidence-only state.   |
| `start-adversarial-review` | Starts the reviewer before a revision is submitted.                          |
| `read-adversarial-review` | Reads that reviewer's status and final findings.                              |
| `run-review`            | Starts a review of the latest revision.                                          |
| `submit-review`         | Records the reviewer's verdict and review threads.                               |
| `list-variants`         | Lists the project's attempts.                                                    |
| `list-attempts`         | Deprecated. Use `list-variants`. Its results include an evidence-only state.     |
| `repair-attempt`        | Asks the current owner to continue a correction in its workspace.                |
| `workflow-statuses.read` | Reads the completed, blocked, active, and merge-destination status IDs.         |
| `reconcile-attempt`     | Recovers an attempt whose session disconnected.                                  |
| `select-attempt`        | Chooses which attempt of a ticket later tickets build on. Not for automations.   |
| `request-review`         | Asks a person for an unresolved decision and updates the Needs attention count.      |
| `review`                | Answers a review request. Only a person or an agent can do this.                 |
| `workspace-activity`    | Returns a workspace's sessions and whether any of them is still running.         |

In `workspace-activity`, each session carries a phase: `implementation`, `review`, or `other`. The statuses `queued`, `in_progress`, and `awaiting_input` count as running.

Use these commands for workflow state. Workspace and session records only describe what is running. They do not store review results or ticket statuses.

## Ticket cleanup and merge settings

Archiving or deleting a ticket deletes linked workspaces once no active ticket uses them and the project setting **Delete linked workspaces** (`tickets.deleteLinkedWorkspaces`) is on. The setting is on by default. Deletion removes the worktree, its branch, and any uncommitted changes. The default project workspace and providers without deletion support stay available. Unarchiving restores the ticket, but does not restore deleted workspaces.

The project setting **Mark done on merge** (`tickets.markDoneOnMerge`) is also on by default. Local merges move linked tickets to the **Status after merge** chosen in Planner's workflow settings. Without that choice, tickets stay unchanged. Planner checks GitHub pull request links and linked workspace branches every five minutes with up to eight parallel checks. Install and authenticate GitHub CLI (`gh`) on the host for these checks. Failed GitHub checks leave tickets unchanged and log the failure. Merges do not archive tickets or delete workspaces.


## Historical outcomes

Run `pst pstdio.planner migrate-ticket-outcomes --id PS-12` with Reports compatibility installed to preserve report bodies, files, authorship, timestamps and exact reviewed revisions in ticket Activity. Stable RP references redirect only after the copy is verified. New submissions use `changeRequestActivityId`; reviews use `activityId`. Historical report parameters and stored references remain deprecated compatibility inputs.

*Updated at: 2026-11-12*
