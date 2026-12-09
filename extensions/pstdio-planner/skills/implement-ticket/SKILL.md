---
name: implement-ticket
description: "Implement a ticket end-to-end. Use when asked to implement or complete a ticket."
metadata:
  version: 0.0.26
---

Implement Planner tickets in a Prompt Studio workspace. Produce a committed revision and an implementation Activity entry, then follow the configured review and pull request steps.

Own your assigned work through repairs, validation, PR updates, CI and ticket status. Send updates only when work is complete or a roadblock needs to be escalated to the user. Keep interim details in the ticket or report instead of sending routine progress messages, acknowledgements or repeated status requests to other agents.

## Workspace

When Planner starts an attempt directly in a project folder without a Git base, reuse that execution workspace and conversation. The attempt has its own ID: read its history with `pst pstdio.planner read-attempt-history --attempt-id <attempt-id>`. Keep ticket progress and validation evidence in Planner Activity. Git workspace creation, stack updates, commit-based revision submission, PRs and merges do not apply to that attempt. Do not initialize Git to satisfy those steps. Human requests for that attempt use `--attempt-id <attempt-id>` and its owner session ID.

Always work in a Prompt Studio workspace. Never use `git worktree add` or your agent's own worktree tool. Prompt Studio does not track those, so the ticket, reports, reviews and merges cannot find the work.

- If you run inside a workspace from `pst pstdio.planner run-attempt`, work there.
- Before creating a workspace, inspect the ticket's linked workspaces with `pst pstdio.planner ticket-workspaces --id <ticket>` and managed variants with `pst pstdio.planner list-variants`.
- When the user asks you to resume a ticket, continue the implementation yourself in its existing workspace unless the user specifies otherwise. Inspect the current branch, uncommitted changes, reports and PR before editing. A previous implementation session alone is not a reason to delegate the work back or create another workspace.
- Check sessions in the ticket's linked workspaces with `pst sessions list --workspace-id <workspace-id>`. Coordinate before editing only when another session is actively implementing the same ticket. A historical owner or an unrelated running session does not require a handoff.
- You may read those sessions or ask one for a concise summary of completed work, current source, pending work and blockers. Make a summary-only request explicit so it does not restart implementation. If no other session is working on the ticket, continue without waiting for the previous session to resume or acknowledge a handoff.
- Reuse the workspace for corrections, review fixes and dependency repairs. Preserve existing changes. Managed-attempt ownership and submission checks still apply; never impersonate another session or fabricate a revision.
- When a new workspace is needed, run `pst workspaces create --provider pstdio.worktree --params '{"base":"main"}'`. It prints the workspace shorthand and path. Link each ticket with `pst pstdio.planner link --id <ticket> --workspace <workspace>`, then work at the printed path. Other workspace types use their own provider ID and declared parameters. See [Workspaces](https://prompt.studio/docs/references/cli/workspaces/).
- For several tickets in one workspace, create one workspace and link every ticket to it.
- For one workspace per ticket, create and link a workspace for each ticket.

Create another workspace only when no suitable linked workspace exists, for a useful implementation alternative, or for an explicit request. Workspaces identify variants; they do not own ticket progress. You are responsible for your implementation evidence and ticket updates.

Only a workspace started by `pst pstdio.planner run-attempt --ticket <shorthand>` has a managed attempt. You own its ticket status; Planner does not set it for you. In any other workspace, skip revision submission in step 5 and include the workspace ID, commit SHA, and Activity entry ID in the handoff. See [Attempts](https://prompt.studio/docs/extensions/planner/attempts/#run-an-attempt) and [Who sets the ticket status](https://prompt.studio/docs/extensions/planner/attempts/#who-sets-the-ticket-status).

### Branches and dependency code

Your working branch, dependency base, and delivery target have different roles. Keep the working branch assigned to your workspace. The attempt's recorded base is the code your change builds on. The delivery target comes from the implementation policy; it is not a command to check out that branch or reset your workspace to it.

Before editing a managed attempt (see [Dependencies](https://prompt.studio/docs/extensions/planner/attempts/#dependencies) and [Updating a dependency stack](https://prompt.studio/docs/extensions/planner/attempts/#updating-a-dependency-stack)):

1. Read `pst pstdio.planner read-attempt-history --workspace-id <workspace-id>`. Keep the owner session ID, recorded base, and latest revision number.
2. Read the ticket's dependencies and inspect the required files in this workspace. A submitted prerequisite can exist only on its own branch. A completed ticket or an answered review request does not prove that its commits reached the target branch or your workspace.
3. For dependent work, verify the base with `pst pstdio.planner update-stack --workspace-id <workspace-id> --implementation-session-id <owner-session-id> --expected-head-sha <git-rev-parse-HEAD>`. Commit your existing changes first if the workspace is dirty. Planner combines compatible submitted dependency branches into a base and integrates it in this same workspace. Check its result and the required files before continuing.

Dependency integration is part of implementing this ticket. This assignment authorizes stack updates in your assigned workspace; run them without asking for another confirmation. It does not approve another ticket, merge into the project target, or complete a ticket. Do not recreate prerequisite code, create a replacement attempt, or use a completed status to bypass missing code. Reconcile Git conflicts yourself in this workspace: inspect both revisions, preserve their required behavior and your ticket's changes, resolve the files, commit the merge, and retry `update-stack`. Run the affected tests before submitting. Do not request review or confirmation merely because Git reports conflicts. Ask only when features, concepts, requirements, plans, or architecture conflict and the existing instructions cannot decide the intended behavior. Explain that semantic conflict and the exact choice needed; a conflicting file alone is not a decision.

## Workflow

For Prompt Studio changes, check the extension-level solution before writing code, especially when the ticket does not specify how to fix the problem. Prefer the owning extension's commands, public APIs and storage. Core changes should be rare and provide a general workbench capability; explain what capability is missing before changing core. Keep extension workflow identity separate from the host resources it uses. For example, non-Git Planner attempts can reference the existing project workspace; they must not require weakening core workspace uniqueness because Planner used workspace IDs as attempt IDs.

1. Identify the ticket. Pass its shorthand, such as `PS-12`, to `--id`. If it is missing or ambiguous, ask the user to confirm it.
   - For "implement the next ticket", list tickets in the project's ready status with `pst pstdio.planner list-tickets --status <ready-status>`. Use `pst pstdio.planner ticket-status read` and the workflow selections in `implementation-policy` to discover current status IDs and labels.
   - Read the full body with `pst pstdio.planner get-ticket --id <shorthand>` before changing code.
   - Read the workflow options with `pst pstdio.planner implementation-policy`. `adversarialReview` and `openPr` are enabled by default and can be toggled in the current project's Planner settings; see [Implementation options](https://prompt.studio/docs/extensions/planner/#implementation-options). Explicit user instructions for this task take precedence.
   - Update the ticket by its discovered status ID when starting, blocking, resuming, handing off, and meeting the actual completion criteria. Use `pst pstdio.planner update-ticket --id <ticket> --status-id <status-id>`. Labels are presentation; do not assume English names or seeded IDs. An unconfigured optional convenience does not require repeated review requests. Clarify an unclear required project workflow through the existing review request mechanism.
2. Implement only the ticket's scope. For performance work, preserve the frozen B1–B8 catalog (005.10): do not add benchmarks per feature or self-approve workload, metric, fixture, variant or platform changes. Explicit human authorization is required; label benchmark PRs `benchmark` and leave them for human review and merge. Temporary profiling stays outside discovery. Follow the repository's contributor rules and its own requirements documents. Prompt Studio's product requirements apply only when the repository is Prompt Studio. Before adding or changing UI, read `pst pstdio.planner refinement-policy`. When `updateCanvasDesign` is enabled and Canvas is available, follow the project's canvas skill and update the linked design first. Preserve unrelated designs and link exact preview names and source paths in the ticket. Before production UI work, retrieve the design source recorded in the ticket. For a recorded branch and commit, fetch the branch and include the commit, or verify that the reviewed source is already present in this workspace. For a proposal folder, move its changes into production as the canvas skill describes and delete the folder in the same change. For other workspace providers, apply the recorded source snapshot through the project's supported transfer workflow. Verify the exact preview sources; a URL or completed ticket status does not prove that their changes reached this workspace. Resolve a missing source handoff before implementation. Canvas designs replace artifact prototypes. If Canvas is unavailable, use the project's existing design workflow and record why no canvas was linked. If the option is off, record why the design step was skipped. Resolve policy-read failures before implementation.
3. Follow the repository’s candidate-commit requirements before immutable review validation. Run the required validation and adversarial review below, then commit any repairs in the same workspace. Verify failed and affected checks after repairs; retain unchanged passing evidence at its original revision and scope. Do not require another full run by default.
4. Publish the implementation Activity entry described below.
5. Keep the entry `id` returned by Activity publication. Read the commit SHA with `git rev-parse HEAD`, then run:
   - `pst pstdio.planner submit-revision --workspace-id <workspace-id> --implementation-session-id <owner-session-id> --head-sha <head-sha> --change-request-activity-id <entry-id> --expected-revision <last-revision-number>`
   - Read the owner session ID and last revision number with `pst pstdio.planner read-attempt-history --workspace-id <workspace-id>`. Use revision 0 before the first submission. Later corrections append revisions in the same workspace. Previous verdicts remain on their original commits; do not reopen or dismiss them to unlock submission.
   - Update the appropriate ticket handoff status. A handoff status does not request another managed reviewer. A completed status requires the task's actual delivery or acceptance, including latest-head CI and merge when required.
6. Follow the completion steps below.

## When stuck

Create a review request only for a genuine unresolved decision that the existing instructions and your authority cannot settle. Do not ask for routine assumptions, blanket risk acceptance, handoff acknowledgement, missing credentials, access, resources, reproduction details, or a non-decision action.

For an independent non-decision blocker, discover the configured Blocked status with `pst pstdio.planner ticket-status read`, then use `pst pstdio.planner update-ticket --id <ticket> --status <blocked-status> --blocked-reason "<what is missing and what allows work to continue>"`. Clear the reason when resolved and resume the appropriate status. Keep dependency waiting in `depends_on`, without an independent blocked reason.

Keep request text to at most 80 words, excluding document links. Identify the ticket in the title. Prefer **Problem**, **Solution**, and **Downside**, with one short sentence per part; use another structure when it makes the decision clearer. State the decision, mark the recommended choice, and name the main cost of each option. Keep question and option labels short; do not repeat the summary in them. Use a required choice question; add optional notes only when useful. Do not add confirmation or risk checklists that contain no decision.

Use descriptive Markdown links to relevant documents or exact sections, such as the proposal, ADR, design, or report. Include as many relevant links as needed. Reuse existing documents and link supporting evidence, background, and implementation detail instead of copying them into the request. Keep the choice and essential trade-offs visible without opening the links.

This example assumes the ticket has an attached `files/release-plan.md` and no agreed first-release audience.

```bash
pst pstdio.planner request-review --ticket PS-12 \
  --title "PS-12 · Choose the first release audience" \
  --instructions "**Problem:** The export is ready, but its first release audience is undecided.

**Solution:** Release to the internal project first (recommended), or to everyone now.

**Downside:** An internal release delays wider access; releasing to everyone exposes more people to faults.

**Details:** [Release plan](files/release-plan.md)." \
  --request '{"kind":"decision","questions":[{"id":"audience","label":"Who should receive the first release?","required":true,"input":{"kind":"single-choice","options":[{"id":"internal","label":"Internal project first (recommended)"},{"id":"everyone","label":"Everyone now"}]}}]}'
```

Read saved answers with `pst pstdio.planner review-requests read --request-id <request-id>` before continuing. Never answer your own request.

For a decision in a managed workspace, pass `--workspace-id <workspace-id>` and `--session-id <implementation-session-id>`. Optional guards must use the latest recorded state.

Keep the returned request ID. Stop work that depends on the answer. After the person answers, read `pst pstdio.planner review-requests read --request-id <request-id>`, verify the saved decision against the actual files and Git history, then resume. "Completion confirmed" records an answer; it does not integrate code. If the same blocker remains, inspect and repair the dependency base before asking for the same decision again. Describe unchanged evidence clearly instead of treating repeated resumes as progress. Never answer your own request for the person. `run-review` is for reviewing code, not requesting decisions.

## Cloud tests and previews

Run agent tests primarily in configured cloud workspaces, including focused red/green checks and `test:review`. Prefer cloud app previews for app checks. Check the available cloud skills and provider before choosing local execution. Use `run-cloud-tests` and `launch-cloud-demo` when installed.

The equipped cloud test runtime provides a dedicated Docker daemon and self-contained Git history with comparison refs. Commit the candidate, fetch the intended base on the host, and select `--ref <commit>` for review. On older deployments, check `docker info` and `git merge-base origin/main HEAD`; upgrade missing prerequisites before review. Focused checks do not replace the gate.

Run tests against the intended branch or working tree. Keep the required suites and prerequisites. Record the source revision, cloud workspace and run IDs, result, and full log path. Collect the result and verify test workspaces stop when finished, including failed runs.

Use a cloud preview for app checks when available. Verify the dashboard and affected view, keep its link and expiry in private task evidence, and stop previews when they are no longer needed. Keep deployment addresses, login links, and credentials out of commits and public PR text.

If a cloud provider is unavailable or cannot support a required dependency, such as Docker, use the repository's supported local workflow and record why. Missing cloud support never removes a required check or makes an unrun test pass.

## Adversarial review

Read `pst pstdio.planner implementation-policy` again after implementation and validation. When `adversarialReview` is enabled, run an adversarial review automatically before the final commit and handoff. The setting controls this step; do not ask for confirmation. When disabled, skip the review unless the user explicitly requested it.

Repository rules that require an independent review still apply when the setting is off. Planner starts an independent reviewer with the policy's `reviewHarness`. When it is `null`, the reviewer uses the project's Runtime default:

1. Run `pst pstdio.planner start-adversarial-review --ticket <ticket> --workspace-id <workspace-id>`. For a project-folder attempt, add `--attempt-id <attempt-id>`. Keep the returned session ID. Do not start a second reviewer while it runs. If all session slots are in use, the command stops the queued reviewer and reports why it could not start.
2. Stay in this turn and leave the files unchanged. Wait about 30 seconds between `pst pstdio.planner read-adversarial-review --session-id <session-id>` calls until `finished` is true. While the status is `awaiting_input`, the reviewer needs a person to answer or approve something.
3. Use `findings`. If the reviewer cannot start, ends without findings, or needs a person who does not answer, stop it with `pst sessions stop --id <session-id>` when it is still running. Do not substitute another model or present your own review as this one. Record the review as unfinished work, with the reason, in the implementation Activity entry. If repository rules require the review, report the blocker before handing off.

Fix relevant findings before handoff. This is the normal review step. Do not launch `run-review` again merely to finish a Planner phase; use it only for an explicit additional review task. Review evidence never moves ticket progress.

## Completion

Read `pst pstdio.planner implementation-policy` again before handoff so changes to the settings take effect.

- When `openPr` is enabled and validation has passed, push the implementation branch and open a draft PR against `defaultTargetBranch` from the policy, or the repository's default branch when unset. A value such as `origin/main` selects `main` on `origin`. Reuse an existing PR for that branch. Follow the repository's PR title rules. Like a ticket title, the PR title names what gets better for the person, not the code change. Write the description with the sections of the repository's PR template, such as `.github/pull_request_template.md`, in the same order, and include the ticket shorthand. Without a template, include the ticket shorthand, a summary, and validation results. With GitHub CLI, use `gh pr create --draft --base <target-branch> --title <title> --body-file <path>`. The body file replaces the template, so copy its headings into the file.
  - Inspect the diff against that target. A stacked branch can include prerequisite changes that have not reached the target yet. Name those dependencies and their PRs in the description. Do not claim they are merged or change a configured PR target to hide them.
- For a PR that changes benchmarks, add the `benchmark` label. Read current labels before any merge action. Agents must not merge, enable auto-merge, or enqueue a `benchmark` PR; leave it for a human even when CI is green, and do not remove the label to bypass this rule.
- Import the PR with `pst pstdio.github pull-requests import --url <pr-url>`. Use the returned ResourceRef as `--to` in `pst resources link --from '{"type":"ticket","id":"<ticket-id>","extensionId":"pstdio.planner"}' --to '<returned ResourceRef JSON>' --role result`. Shared links are idempotent; inspect them with `pst resources links --help`. Use `context` only for reference PRs, which cannot prove delivery. The retired `tickets link-review` command accepts only non-GitHub review URLs. Include the PR URL in the handoff. If pushing, creating, or linking fails, report the blocker without claiming that step succeeded.
- When `openPr` is disabled, skip PR creation and linking unless the user requested them.
- When repository rules require agents to mark the PR ready before handoff, follow them, and update the ticket handoff status from step 5 only after that.

## Implementation Activity

Use the shipped `use-resource-activity` skill. Publish on the ticket, using the complete ResourceRef from `pst pstdio.planner get-ticket` and the project ID. Read relevant prior entries before implementation. The source session/workspace are context; sessions have no Activity destination.

After validation, review and the final commit, publish one `implementation` entry with the concrete problem and resulting behavior, the implementation choice, useful code/documentation links, validation evidence and attachments, and explicit unfinished work, shortcuts, and blockers (`None` when absent). Its revision must include the owner implementation session, workspace, exact HEAD, dependency base SHA, and next attempt revision number. Attach concrete logs/screenshots through `pst resources activity attach`, then use `pst resources activity publish --resource '<ResourceRef JSON>' --file <outcome.json>`. Keep the returned entry ID for `submit-revision`.

Only the independent reviewer publishes a `review` entry. Do not create a duplicate Reports outcome. Historical Reports evidence remains readable and can be migrated with `pst pstdio.planner migrate-ticket-outcomes --id <ticket>`; new submissions do not need Reports installed.

### Repair a changed dependency base

For a `tickets next` action of `update-stack`, reuse the listed workspace and its implementation session. See [Updating a dependency stack](https://prompt.studio/docs/extensions/planner/attempts/#updating-a-dependency-stack). Read the ticket and existing review findings. Run `pst pstdio.planner update-stack` with the exact workspace HEAD and owner session; resolve any merge conflicts, commit, and retry. Preserve the ticket's branch and PR target rules. Validate the result, run the configured adversarial review, publish a fresh implementation entry, and submit the exact HEAD with `--expected-revision`. A passed review stays on its old revision; do not fabricate a rejection or reopen it to permit a correction. Complete required CI on the latest pushed PR commit.

### Recover a missing workspace

A `recover-workspace` action is runnable work. For manual work, run `pst pstdio.planner run-attempt --ticket <ticket>` to recover the selected attempt. Auto Build can also dispatch eligible recovery when enabled; do not enable it for a manual task. An explicit manual resume can continue a previously stopped owner, while automatic recovery keeps user-stopped work paused. Planner creates a managed continuation from available Git code and passes the old attempt, session, revision, report and PR references. Missing workspace availability alone does not require a decision or a blocked ticket.

In the continuation, read those references and restore previous code from surviving branches, commits or PRs. Fetch the PR branch when needed. If no previous code can be found, restart from the ticket requirements. Record what was recovered and what had to be redone. Keep the new assigned workspace and branch, integrate required dependencies with update-stack, validate, and submit a fresh revision. Old attempts and approvals remain historical evidence; they do not approve the recovered revision. Real dependency, access, assignment and review-request rules still apply. Never replace an intact workspace or a running owner merely to repair a stack.

## Critical UI verification

Require browser or visual checks only for critical risks: a blocked primary task, hidden essential content or controls, broken keyboard/focus behavior, preview isolation, or a critical regression. Use the smallest representative scenario. Add screenshot comparisons only when appearance is the critical contract and behavioral assertions cannot establish it. Routine copy, spacing, cosmetic, and documentation changes do not require browser runs or screenshots. Explicit user-requested visual verification still applies. Keep Canvas examples for exploration. A visual example does not require a matching automated test. Name the critical risk covered by any new browser check. Ordinary relevant unit, type, and build checks still apply.
