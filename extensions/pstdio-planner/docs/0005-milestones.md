# Milestones

Milestones are dated goals for groups of tickets. Open **Settings → Project Planner → Milestones** to see them. Use **Add milestone** to create one, or select a row to change its name and date.

Set a ticket's milestone in its **Properties** panel, by editing the Milestone property on a Kanban card, or by dragging the card into a milestone group on the board. A ticket belongs to at most one milestone. Tickets without one are **Unscheduled**. Deleting a milestone keeps its tickets and leaves them unscheduled.

Use ticket filters, sorting, and grouping with **Milestone**, **Milestone date**, **Milestone progress**, **Needs attention**, and **Review requests**. For example, group the board by Milestone, exclude **Completed past milestone**, or show **Needs attention → Yes**. These choices save with each board view.

Milestone progress uses active tickets. A milestone is **Complete** when every active ticket in it has a completed status, and **Completed past milestone** once it is complete and its date has passed. Archived tickets have no milestone properties. Completed statuses come from **Settings → Project Planner → Workflow & automation**.

A ticket needs attention when it is unfinished and has a pending review request, unfinished prerequisites or dependents, a blocked status, a recorded blocker, or a milestone due within seven days.

## CLI

```sh
pst pstdio.planner timeline settings read
pst pstdio.planner timeline deadline create --date 2026-10-15 --name Preview
pst pstdio.planner timeline deadline update --deadline 2026-10-15 --date 2026-10-17
pst pstdio.planner timeline deadline delete --deadline 2026-10-17
pst pstdio.planner timeline plan move --ticket PS-32 --deadline 2026-10-15
pst pstdio.planner timeline plan move --ticket PS-32 --deadline none
```

A milestone is named by its id or, when only one milestone falls on that day, by its date. The command names keep their earlier `timeline` prefix.

## Recover an interrupted write

Milestone writes use guards owned by the running Planner runtime. A guard is released when its write succeeds or fails, and a crash clears the guards when the process exits. If another write is still running, retry after it finishes. If the runtime has stopped responding, restart Prompt Studio and retry. See [the runtime write-guard decision](../../../documentation/adrs/0083-temporary-runtime-planner-write-guards.md).

*Updated at: 2026-12-15*
