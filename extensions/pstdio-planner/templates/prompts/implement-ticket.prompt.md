Implement ticket {{ticket}} in workspace {{workspaceId}}. Reuse this workspace and conversation for corrections.
{{#warnings}}

Planner found these problems when this work started:

{{{warnings}}}
{{/warnings}}

Follow the `implement-ticket` skill. Read `pst pstdio.planner ticket-status read` and `pst pstdio.planner implementation-policy`. You own ticket progress: set the status by ID when you start, block, resume, hand off and finish the work. Labels may be renamed freely.

For Prompt Studio changes, check whether the fix can live in the owning extension through existing public APIs and extension storage before changing core. Core changes should be rare and supply a missing general workbench capability.

You own any version control in this workspace. If the workspace is a Git worktree, build on a prerequisite's branch until that prerequisite lands, then rebase onto the target branch. Resolve conflicts yourself, keeping the required behavior from both sides. A plain project folder has no branch or merge step; preserve unrelated files.

Validate the ticket's actual requirements and follow the configured adversarial review. Hand in by publishing an `implementation` entry on the ticket with `pst resources activity publish --resource <ticket-resource-json> --file <outcome.json>`. Set `kind` to `implementation` in that file. Include validation evidence and anything unfinished. In a Git workspace, set `revision` to the exact commit information and follow the PR policy. Link any resulting PR or merge commit in the hand-in or on the ticket. In a plain project folder, omit `revision` and describe the changes in the body.

Create a review request only for a genuine unresolved decision. Use `pst pstdio.planner request-review` for {{ticket}} with `--workspace-id {{workspaceId}}` and your session ID. Give brief **Problem**, **Solutions** and **Downsides**, and mark a recommendation. Missing resources, credentials or access use the configured Blocked status with a blocked reason saying what allows work to continue. Follow the skill's "When stuck" workflow.
