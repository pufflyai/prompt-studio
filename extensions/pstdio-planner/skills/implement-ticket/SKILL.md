---
name: implement-ticket
description: "Implement a ticket end-to-end. Use when asked to implement or complete a ticket."
metadata:
  version: 0.0.28
---

Implement Planner tickets in a Prompt Studio workspace. You own version control, validation, the hand-in Activity entry, the configured review and pull request steps, and the ticket status.

Own your assigned work through repairs, validation, PR updates, CI and ticket status. Send updates only when work is complete or a roadblock needs to be escalated to the user. Keep interim details in the ticket or report instead of sending routine progress messages, acknowledgements or repeated status requests to other agents.

## Workspace

Always work in a Prompt Studio workspace. Never use `git worktree add` or your agent's own worktree tool. Prompt Studio does not track those, so the ticket cannot find the work.

- If you run inside a workspace started by `pst pstdio.planner start-work`, work there.
- Before creating a workspace, inspect the ticket's linked workspaces with `pst pstdio.planner ticket-workspaces --id <ticket>`.
- When the user asks you to resume a ticket, continue the implementation yourself in its existing workspace unless the user specifies otherwise. Inspect the current branch, uncommitted changes, ticket Activity and PR before editing. A previous implementation session alone is not a reason to delegate the work back or create another workspace.
- Check sessions in the ticket's linked workspaces with `pst sessions list --workspace-id <workspace-id>`. Coordinate before editing only when another session is actively implementing the same ticket. A historical owner or an unrelated running session does not require a handoff.
- You may read those sessions or ask one for a concise summary of completed work, current source, pending work and blockers. Make a summary-only request explicit so it does not restart implementation.
- Reuse the workspace for corrections, review fixes and rebases. Preserve existing changes.
- When you need a new Git workspace, run `pst workspaces create --provider pstdio.worktree --params '{"base":"main"}'`, then `pst pstdio.planner link --id <ticket> --workspace <workspace>`. Work at the printed path. Other workspace types use their own provider ID and declared parameters. In a plain project folder, link its existing workspace. `pst pstdio.planner start-work` is for handing work to a new implementation conversation. See [Workspaces](https://prompt.studio/docs/references/cli/workspaces/).
- For several tickets in one workspace, create one workspace and link every ticket to it.

`start-work` returns `warnings` for prerequisites that are not completed and for open requests. Read them before editing. See [Starting work](https://prompt.studio/docs/extensions/planner/starting-work/).

### Version control

You own Git in your workspace. Keep the branch assigned to your workspace; the target branch from `implementation-policy` is where the work will land, not a branch to check out or reset to.

- When a prerequisite has not landed yet, build on its branch: merge or rebase its branch into yours and inspect the required files. A completed ticket or an answered request does not prove that its code reached your workspace.
- When the prerequisite lands on the target, rebase onto the target branch.
- Resolve conflicts yourself: inspect both sides, keep their required behavior and your ticket's changes, then run the affected tests. Do not request review or confirmation merely because Git reports conflicts. Ask only when features, requirements, plans, or architecture conflict and the existing instructions cannot decide the intended behavior.
- In a plain project folder there is no branch or merge step. Do not initialize Git; preserve unrelated files.

## Workflow

For Prompt Studio changes, check the extension-level solution before writing code, especially when the ticket does not specify how to fix the problem. Prefer the owning extension's commands, public APIs and storage. Core changes should be rare and provide a general workbench capability; explain what capability is missing before changing core. Keep extension workflow identity separate from the host resources it uses.

1. Identify the ticket. Pass its shorthand, such as `PS-12`, to `--id`. If it is missing or ambiguous, ask the user to confirm it.
   - For "implement the next ticket", list tickets in the project's ready status with `pst pstdio.planner list-tickets --status <ready-status>`. Use `pst pstdio.planner ticket-status read` and the workflow selections in `implementation-policy` to discover current status IDs and labels.
   - Read the full body with `pst pstdio.planner get-ticket --id <shorthand>` before changing code.
   - Read the workflow options with `pst pstdio.planner implementation-policy`. `adversarialReview` and `openPr` are enabled by default and can be toggled in the current project's Planner settings; see [Implementation options](https://prompt.studio/docs/extensions/planner/#implementation-options). Explicit user instructions for this task take precedence.
   - Update the ticket by its discovered status ID when starting, blocking, resuming, handing off, and meeting the actual completion criteria. Use `pst pstdio.planner update-ticket --id <ticket> --status-id <status-id>`. Labels are presentation; do not assume English names or seeded IDs. An unconfigured optional convenience does not require repeated review requests. Clarify an unclear required project workflow through the existing review request mechanism.
2. Implement only the ticket's scope. For performance work, preserve the frozen catalog including the on-demand B9 Notes workload (005.10): do not add benchmarks per feature or self-approve workload, metric, fixture, variant or platform changes. Semantic changes require explicit human authorization. Label benchmark PRs `benchmark` and apply the merge rules below. Temporary profiling stays outside discovery. Follow the repository's contributor rules and its own requirements documents. Prompt Studio's product requirements apply only when the repository is Prompt Studio. Before adding or changing UI, read `pst pstdio.planner refinement-policy`. When `updateCanvasDesign` is enabled and Canvas is available, follow the project's canvas skill and update the linked design first. Preserve unrelated designs and link exact preview names and source paths in the ticket. Before production UI work, retrieve the design source recorded in the ticket. For a recorded branch and commit, fetch the branch and include the commit, or verify that the reviewed source is already present in this workspace. For a proposal folder, move its changes into production as the canvas skill describes and delete the folder in the same change. For other workspace providers, apply the recorded source snapshot through the project's supported transfer workflow. Verify the exact preview sources; a URL or completed ticket status does not prove that their changes reached this workspace. Resolve a missing source handoff before implementation. Canvas designs replace artifact prototypes. If Canvas is unavailable, use the project's existing design workflow and record why no canvas was linked. If the option is off, record why the design step was skipped. Resolve policy-read failures before implementation.
3. Follow the repository’s candidate-commit requirements before immutable review validation. Run the required validation and adversarial review below, then commit any repairs in the same workspace. Verify failed and affected checks after repairs; retain unchanged passing evidence at its original revision and scope. Do not require another full run by default.
4. Publish the implementation Activity entry described below. When a review is required, send the saved hand-in to the independent reviewer so they can publish their verdict against it.
5. Update the appropriate ticket handoff status. A completed status requires the task's actual delivery or acceptance, including latest-head CI and merge when required.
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

For a decision about work in a workspace, pass `--workspace-id <workspace-id>` and `--session-id <your-session-id>` so opening the request resumes you.

Keep the returned request ID. Stop work that depends on the answer. After the person answers, read `pst pstdio.planner review-requests read --request-id <request-id>`, verify the saved decision against the actual files and Git history, then resume. "Completion confirmed" records an answer; it does not integrate code. If the same blocker remains, inspect and repair your branch before asking for the same decision again. Describe unchanged evidence clearly instead of treating repeated resumes as progress. Never answer your own request for the person. Requests are for decisions, not code review.

## Cloud tests and previews

Run agent tests primarily in configured cloud workspaces, including focused red/green checks and `test:review`. Prefer cloud app previews for app checks. Check the available cloud skills and provider before choosing local execution. Use `run-cloud-tests` and `launch-cloud-demo` when installed.

The equipped cloud test runtime provides a dedicated Docker daemon and self-contained Git history with comparison refs. Commit the candidate, fetch the intended base on the host, and select `--ref <commit>` for review. On older deployments, check `docker info` and `git merge-base origin/main HEAD`; upgrade missing prerequisites before review. Focused checks do not replace the gate.

Run tests against the intended branch or working tree. Keep the required suites and prerequisites. Record the source revision, cloud workspace and run IDs, result, and full log path. Collect the result and verify test workspaces stop when finished, including failed runs.

Use a cloud preview for app checks when available. Verify the dashboard and affected view, keep its link and expiry in private task evidence, and stop previews when they are no longer needed. Keep deployment addresses, login links, and credentials out of commits and public PR text.

If a cloud provider is unavailable or cannot support a required dependency, such as Docker, use the repository's supported local workflow and record why. Missing cloud support never removes a required check or makes an unrun test pass.

## Adversarial review

Read `pst pstdio.planner implementation-policy` again after implementation and validation. When `adversarialReview` is enabled, run an adversarial review automatically before the final commit and handoff. The setting controls this step; do not ask for confirmation. When disabled, skip the review unless the user explicitly requested it.

Start a fresh reviewer with `pst pstdio.planner start-adversarial-review --ticket <ticket> --workspace-id <workspace-id>`. The command uses the selected provider, model and options when configured, or the Runtime default. It reports when all session slots are occupied. In a Git workspace, pass `--base <comparison-commit>`. Give the reviewer the full diff, ticket and governing rules. Wait for its report with `pst pstdio.planner read-adversarial-review --session-id <session-id>`.

Fix relevant findings and follow the project’s review rules before handoff. A finding never authorizes new or redesigned UI, or new or changed SDK, API or extension contracts that the ticket does not ask for. Fix it within the existing contracts, or record it as a follow-up ticket for the user to decide. The check returns its findings in the conversation. After you publish the hand-in, use `pst sessions follow-up --id <review-session-id> --prompt <review-instructions>` to give the reviewer the ticket resource reference and saved hand-in ID. Ask them to verify that exact hand-in and publish their verdict and findings on the ticket. If the repair needs a fresh review under the project's rules, have the fresh reviewer check the final hand-in and publish the verdict. Review evidence does not move ticket progress.

## Completion

Read `pst pstdio.planner implementation-policy` again before handoff so changes to the settings take effect.

- In a Git workspace, when `openPr` is enabled and validation has passed, push the implementation branch and open a draft PR against `defaultTargetBranch` from the policy, or the repository's default branch when unset. A value such as `origin/main` selects `main` on `origin`. Reuse an existing PR for that branch. Follow the repository's PR title rules. Like a ticket title, the PR title names what gets better for the person, not the code change. Write the description with the sections of the repository's PR template, such as `.github/pull_request_template.md`, in the same order, and include the ticket shorthand. Without a template, include the ticket shorthand, a summary, and validation results. With GitHub CLI, use `gh pr create --draft --base <target-branch> --title <title> --body-file <path>`. The body file replaces the template, so copy its headings into the file.
  - Inspect the diff against that target. A stacked branch can include prerequisite changes that have not reached the target yet. Name those dependencies and their PRs in the description. Do not claim they are merged or change a configured PR target to hide them.
- Label benchmark PRs `benchmark` and keep the label. Read current labels and the diff before any merge action. If the PR adds a benchmark or changes a performance budget, leave review and merge to a human. Never merge, enable auto-merge or enqueue such a PR. Agents may merge other benchmark PRs after green CI and all applicable reviews, including independent review and any large or visual change review. Frozen workload and timeout approvals still apply.
- Import the PR with `pst pstdio.github pull-requests import --url <pr-url>`. Use the returned ResourceRef as `--to` in `pst resources link --from '{"type":"ticket","id":"<ticket-id>","extensionId":"pstdio.planner"}' --to '<returned ResourceRef JSON>' --role result`. Shared links are idempotent; inspect them with `pst resources links --help`. Use `context` only for reference PRs, which cannot prove delivery. Include the PR URL in the handoff. If pushing, creating, or linking fails, report the blocker without claiming that step succeeded.
- When `openPr` is disabled, skip PR creation and linking unless the user requested them.
- In a plain project folder, hand in through the ticket's Activity after validation and any configured review.
- When repository rules require agents to mark the PR ready before handoff, follow them, and update the ticket handoff status only after that.

## Implementation Activity

Use the shipped `use-resource-activity` skill. Publish on the ticket, using the complete ResourceRef from `pst pstdio.planner get-ticket` and the project ID. Read relevant prior entries before implementation. The source session/workspace are context; sessions have no Activity destination.

After validation, review and the final commit, publish one `implementation` entry with the concrete problem and resulting behavior, the implementation choice, useful code/documentation links, validation evidence and attachments, and explicit unfinished work, shortcuts, and blockers (`None` when absent). In Git, its `revision` names your session, workspace, and the exact head and base commit SHAs. Without Git, omit `revision` and describe the handed-in changes in the body (needs extension API 0.6.6). Attach concrete logs/screenshots through `pst resources activity attach`, then use `pst resources activity publish --resource '<ResourceRef JSON>' --file <outcome.json>`. Keep the returned entry ID for the reviewer.

Only the independent reviewer publishes a `review` entry. Do not create a duplicate Reports outcome.

## Critical UI verification

Require browser or visual checks only for critical risks: a blocked primary task, hidden essential content or controls, broken keyboard/focus behavior, preview isolation, or a critical regression. Use the smallest representative scenario. Add screenshot comparisons only when appearance is the critical contract and behavioral assertions cannot establish it. Routine copy, spacing, cosmetic, and documentation changes do not require browser runs or screenshots. Explicit user-requested visual verification still applies. Keep Canvas examples for exploration. A visual example does not require a matching automated test. Name the critical risk covered by any new browser check. Ordinary relevant unit, type, and build checks still apply.
