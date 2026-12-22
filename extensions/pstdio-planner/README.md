# Planner

Planner adds tickets to Prompt Studio. Plan work on a board, hand tickets to coding agents, and review what they deliver.

## Install

Planner is not installed by default. Open **Settings → Project → Extensions**, find **Project Planner** under **Available**, and select **Install**. You can also run this inside a project folder:

```sh
pst extensions add pstdio-planner
```

Agents publish implementation and independent review outcomes to the ticket’s core Activity feed.

Ticket navigation groups linked resources by their owning resource type, including Workspaces, Sessions, Pull requests, and Notes. Type groups keep their contents visible while additional links load in bounded pages. Attached ticket files show their content without ticket Activity or Needs attention controls; returning to the ticket restores those controls.


## What Planner adds

- Dated **milestones** for groups of tickets. See [Milestones](docs/0005-milestones.md).
- A **Tickets** board in the project sidebar, and a page for each ticket. See [Dashboard](docs/0003-dashboard.md).
- Statuses and tags for each project. See [Tags and statuses](docs/0001-tags-and-statuses.md).
- **Implement ticket** (`start-work`): Planner creates a workspace linked to the ticket and starts an agent there. The agent does version control, keeps the ticket status current, and records hand-ins and reviews in the ticket's Activity. See [Starting work](docs/0002-starting-work.md).
- Enable **Tickets (React)** in **Project Planner → Workflow & automation** to review a selected card beside the board. The original Tickets page stays available. See [Switching ticket views](docs/0007-ticket-views.md).
- **[Review Queue](docs/0006-review-requests.md#review-several-tickets)** lists tickets with pending requests. Choose a ticket to answer in place.
- Needs attention: the place for ticket actions that need a person. It currently contains review requests for tasks and decisions. See [Needs attention](docs/0006-review-requests.md).
- The `pst pstdio.planner`, `pst pstdio.planner ticket-status`, and `pst pstdio.planner ticket-tag` commands. See [CLI](docs/0004-cli.md).
- Skills that teach agents to work with tickets: `create-ticket`, `create-proposal`, `create-sub-tickets`, `refine-ticket`, and `implement-ticket`.
- **Cleanup board** in the Tickets breadcrumb dropdown starts an agent session to reconcile stale statuses and blocked reasons across unfinished tickets. Its editable `cleanup-board` prompt requires evidence for changes and leaves tickets with ongoing or unverifiable sessions untouched. It reviews the whole project, regardless of view filters.
- Ticket, prompt, and document templates. Edit them in **Settings → Project → Templates**.

Use **Open tickets** in the dashboard command palette to open the current project's Tickets board.

## Ticket numbers

Core assigns ticket numbers. Planner reads the current number from core instead of storing its own copy. After devices reconnect, core repairs duplicate numbers and keeps old numbers as aliases. An old number that matches one ticket still opens that ticket. A shared alias shows every matching ticket in search and opens every match from a file link; `pst pstdio.planner get-ticket --id <number>` returns all matches. Use the stable ticket ID when changing a ticket through a shared alias.

Local ticket folders follow the current number. Planner preserves unsaved text and attached files when it moves an owned checkout after a renumber. Workspace links use ticket IDs, so an old branch number does not attach the workspace to a different ticket.

## Refinement options

Open Settings → Project Planner → Workflow & automation. **Update canvas designs for UI changes** is enabled by default. It applies to tickets that add or change UI, including changes to existing features.

The ticket skills read the project option with `pst pstdio.planner refinement-policy`. The result contains `updateCanvasDesign`. When enabled, the agent follows the project's canvas skill and updates the live design before completing the ticket or changing production UI. The ticket links the canvas page, exact preview names, source paths, and a short walkthrough. This replaces the artifact prototype requirement. If the option is off, the agent records why it skipped the design step. If Canvas is unavailable, the agent uses the project's existing design workflow and records why no canvas was linked. Tickets without UI changes do not require one.

Install the optional **Pages** extension from Extensions to use prototypes. Its extension ID is `pstdio.artifacts`. Refinement does not install it automatically. Shared ticket workflow options belong to Planner alongside its refinement and implementation skills.

## Implementation options

Open Settings → Project Planner → Workflow & automation, to configure the `implement-ticket` workflow:

- **Adversarial review** runs a review automatically before the final commit and handoff.
- **Reviewer model** selects the provider, model and options for that review, which runs in its own session. Until you choose a provider, it uses **Default agent and model** from Runtime settings. Saving with **Adversarial review** off returns it to the default and locks it until you save with the review on. If the reviewer cannot run, the agent reports the blocker in the handoff and follows the project’s review rules.
- **Open PR** opens a draft pull request after validation and links it to the ticket.
- **Target branch** is free text, such as `origin/main`, that the agent rebases onto. Leave it empty to use the repository's default branch.

The options apply only to the current project. Adversarial review and Open PR are on by default. Projects without a local Git folder can still set the review and pull request options.

The skill reads these options with `pst pstdio.planner implementation-policy` and follows them without asking. Instructions you give for a specific task take precedence.

**Maximum in-progress tickets** defaults to 8. Automations that start ticket work can read the limit with `pst pstdio.planner automation-policy`. A limit of 0 pauses new automated starts for callers that use this policy.

Ticket tags have their own panel in **Settings → Project**.

## Manual ticket order

Planner uses public core order positions for moves and new tickets. Offline moves
merge into the same order on each device, with each stable ticket once. Filtered
rows retain their global place; archived tickets do not enter active board moves.

Storage migration 4 imports numeric order by rank and stable ticket ID with
`migration.position`, preserving IDs and content. It keeps old ranks until every
position is saved, then removes them. An interrupted import can resume. New moves
use `storage.positions.between`; Planner no longer computes numeric midpoints or
rebalances neighbours.

A legacy card can arrive from an offline device after the shared migration has
finished. Planner inserts such arrivals after the current order using core
positions, without resetting existing manual moves. Ordinary content edits keep
the freshly stored position; only explicit order actions replace it.

Metadata updates use the public observed-read and conditional-update API from
PS-1073. If a remote edit wins, Planner reads the new value and recomputes only the
intended metadata. A matching published host and SDK are required; a development
SDK link does not satisfy the production delivery gate.


## Offline tag edits

Ticket commands keep flat `tagIds`. The data layer projects single choices and
multi-select lists from private per-tag selections. Each multi-select option has
its own stored membership value, so adding a flag offline preserves another
device's different addition. Clearing a list removes observed choices while
retaining additions made concurrently. Ordinary storage arrays remain whole values.

Existing `tags` values remain migration input when selections are first edited.
A single/multi conversion preserves a concurrent choice as an editable list;
a later explicit selection resolves it. Storage also fences each observed record
lifetime, so an offline edit cannot change a deleted-and-recreated ticket.

*Updated at: 2026-12-09*
