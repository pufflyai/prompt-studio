---
name: hand-off-review
description: Publish a Prompt Studio PR that needs human approval to Reviews, act on the reviewer's decision, and merge it once approved. Use for visual, architecture, database schema, large and benchmark PRs before requesting review, after revising one, and when a review is approved, rejected or has changes requested.
---

# Hand off a review

You own the PR until it merges. Approval in Reviews is the go-ahead to merge, so do not ask again.

A question about a ticket that has no PR to approve is not a handoff. Ask it with `pst pstdio.planner request-review`. It appears in Reviews too.

## Publish

1. Finish the checks required for a ready PR (004.1.7) and push the commit you want reviewed.
2. List every reason the PR needs approval (004.1.14): `visual`, `architecture`, `database`, `large` or `benchmark`.
3. For a visual change, capture each important state from that commit with synthetic data. For the other reasons, write a brief in plain language: what changes, why, the risks, how to undo it and what the reviewer must decide.
4. Follow **Hand off a review** in `.pstdio/extensions/pstdio-dev/README.md` to publish them and, when possible, a live preview. Put the commit in `source`. For a revision, say in `changes` what you changed in response to the feedback.
5. Run the handoff from your own session. It records that session, and approval sends the merge request there.
6. Check the `sync` output, then post the handoff comment (008.7).

Never use the full gallery import for one PR. It removes everyone else's entries.

## After feedback

Read the comment with `pst pstdio.dev reviews list`. For **Changes requested**, revise the PR and publish again. For **Rejected**, do what the comment asks and do not merge.

## After approval

1. Run `pst pstdio.dev reviews list` and confirm that the PR is still approved. Stop if the decision changed.
2. Compare the PR head with the approved commit. If the reviewed behavior changed since then, publish the new state for review instead of merging. Merges from `main` and changes that do not affect what was reviewed keep the approval.
3. Move the ticket to In Progress (004.2.7). If the PR needs changes, make them in its own workspace, never in the main checkout. Resolve conflicts and review threads, and get CI green on the latest commit.
4. Follow the remaining merge rules in `documentation/guidance/0004-ci.md`. Never merge a PR that only a person may merge (004.1.11). For a stack, merge the approved PRs from the bottom up and leave the others open.
5. Add the PR to the merge queue. `gh pr merge` does not work in this repository:

   ```sh
   id=$(gh pr view <number> --json id -q .id)
   gh api graphql -f query="mutation{enqueuePullRequest(input:{pullRequestId:\"$id\"}){mergeQueueEntry{position state}}}"
   ```

6. Watch the PR until it merges. If the queue removes it, fix the cause and queue it again.
7. Once it has merged, mark the review implemented with `pst pstdio.dev reviews implemented --pr <number>`. The reviewer has no button for this.
8. Move the ticket to Done when no work remains. If something blocks the merge, report the blocker on the ticket.
