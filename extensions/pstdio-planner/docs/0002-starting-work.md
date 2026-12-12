# Starting work

Planner gives a ticket a workspace and an agent conversation. The agent does the work, keeps the ticket status current, and records its hand-in and any review in the ticket's Activity. Planner does not know about Git, branches, or pull requests.

## Words used on this page

A workspace is a place where work on a project happens. The project folder is one workspace. Prompt Studio can create more, such as a Git worktree: a second checkout of your repository in its own folder.

Activity is the ticket's history: comments, status changes, implementation hand-ins and reviews.

## Before you start

You need a project opened from a local folder and an agent, such as [Claude Code](../../harness-claude-code/README.md), [Codex](../../harness-codex/README.md), or [OpenCode](../../harness-open-code/README.md). Git is optional.

## Start work on a ticket

Open a ticket and choose **Implement ticket** from its actions menu. From a terminal, run:

```sh
pst pstdio.planner start-work --ticket PS-12
```

Planner then:

1. Creates a workspace linked to the ticket. With no workspace type chosen it tries a Git worktree, and uses the project folder when the project cannot host one. Choose another type in the dashboard or with `--workspace`.
2. Starts an implementation conversation in that workspace, linked to the ticket, with the [implement-ticket prompt](../templates/prompts/implement-ticket.prompt.md).
3. Returns the workspace, the conversation, and any warnings.

To continue in a workspace that already exists, pass `--workspace-id <workspace>`. The workspace must be linked to the ticket. Planner starts a new conversation there instead of creating a workspace.

The project folder has no isolation, so Planner refuses to start work there while another session runs in it, however the folder was chosen. Wait for that session to finish, or start the work in another workspace. Only one start in the project folder runs at a time; a second one is refused and can be retried.

Otherwise work always starts. These conditions come back as `warnings`, so the agent or person can decide what to do:

| Reason               | Meaning                                                              |
| -------------------- | -------------------------------------------------------------------- |
| `not-completed`      | A direct prerequisite is not in a completed status.                  |
| `dependency-missing` | A prerequisite no longer exists.                                     |
| `dependency-cycle`   | The prerequisites form a cycle.                                      |
| `open-request`       | A request on the ticket or one of its prerequisites is not answered. |

Completed statuses are chosen in **Settings → Project Planner → Workflow & automation**. Set prerequisites with `--depends-on` on [`create-ticket` and `update-ticket`](0004-cli.md#dependencies).

## Workspaces on a ticket

The **Workspaces** section of a ticket lists only workspaces explicitly linked to it. The project folder appears as **Project folder** only when linked. Tickets without linked workspaces hide this section.

**Create workspace** opens a form where you choose a workspace type, called a provider, and fill in its options. It links the new workspace to the ticket without starting an agent. To link an existing workspace or conversation, use [`pst pstdio.planner link`](0004-cli.md#link-workspaces-and-sessions).

## Version control

Version control is the agent's job. In a Git worktree, the agent builds on a prerequisite's branch until that prerequisite lands, then rebases onto the target branch and resolves conflicts itself. The target branch setting (`implementation.defaultTargetBranch`) only appears in the agent's instructions. In a plain folder there is no branch or merge step.

## Hand-ins and reviews

The agent hands in by publishing an `implementation` entry on the ticket:

```sh
pst resources activity publish --resource '<ticket-resource-json>' --file outcome.json
```

Set `kind` to `implementation` in `outcome.json`. Git work names its exact head and base commit SHAs as the entry's `revision`, with the validation evidence and anything unfinished. Work in a project without Git omits `revision` and describes the handed-in changes in the body; this needs a host with extension API 0.6.6 or later ([#2832](https://github.com/pufflyai/prompt-studio/pull/2832)). An independent review is a separate conversation, started with `pst sessions create`, that publishes a `review` entry naming the implementation it checked by `implementationId`. A review of a hand-in without a revision omits `revision` too. Reply to a finding in Activity and resolve its discussion after addressing it. See the [use-resource-activity skill](../../pstdio-skills/skills/use-resource-activity/SKILL.md).

A pull request is linked to the ticket as a result: import it with `pst pstdio.github pull-requests import --url <pr>`, then run `pst resources link --role result`.

## Who sets the ticket status

The agent keeps its ticket's status current, and a person can change it at any time. Planner never moves a ticket when work starts, a conversation stops, a review is published, or code is merged. The [implement-ticket skill](../skills/implement-ticket/SKILL.md) tells the agent which status changes to make.

## Requests

When the agent needs a person's decision, it creates a request with `request-review`. Opening, answering and withdrawing a request each add an entry to the ticket's Activity. See [Needs attention](0006-review-requests.md).

## Ticket cleanup

Archiving or deleting a ticket deletes linked workspaces once no active ticket uses them and **Delete linked workspaces** (`tickets.deleteLinkedWorkspaces`) is on. The setting is on by default. Deletion removes the worktree, its branch, and any uncommitted changes. The project folder and providers that cannot delete stay available. Unarchiving restores the ticket, but not its deleted workspaces.

## Earlier attempts

Older Planner versions stored implementation attempts, review threads and Auto Build records. When a project opens, Planner summarizes each ticket's attempts in Activity before deleting the original records. It checks again after Cloud sync so attempts that arrive later also get a summary. Planner keeps the attempts while their ticket is still syncing or Activity is unavailable. It removes attempts without a summary when the ticket has been deleted.

*Updated at: 2026-12-09*
