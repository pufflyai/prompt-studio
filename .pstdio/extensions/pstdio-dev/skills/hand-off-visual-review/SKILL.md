---
name: hand-off-visual-review
description: Publish a Prompt Studio PR to Visual reviews, act on the reviewer's decision, and merge it once approved. Use before requesting review of a PR labeled visual-change, after revising one, and when a visual review is approved, rejected or has changes requested.
---

# Hand off a visual review

You own the PR until it merges. Approval in Visual reviews is the go-ahead to merge, so do not ask again.

## Publish

1. Finish the checks required for a ready PR (004.1.7) and push the commit you want reviewed.
2. Capture each important state from that commit with synthetic data.
3. Follow **Hand off a visual review** in `.pstdio/extensions/pstdio-dev/README.md` to publish the screenshots and, when possible, a live preview. Put the commit in `source`. For a revision, say in `changes` what you changed in response to the feedback.
4. Run the handoff from your own session. It records that session, and approval sends the merge request there.
5. Check the `sync` output, then post the handoff comment (008.7).

Never use the full gallery import for one PR. It removes everyone else's entries.

## After feedback

Read the comment with `pst pstdio.dev visual-reviews list`. For **Changes requested**, revise the PR and publish again. For **Rejected**, do what the comment asks and do not merge.

## After approval

1. Run `pst pstdio.dev visual-reviews list` and confirm that the PR is still approved. Stop if the decision changed.
2. Compare the PR head with the approved commit. If the UI changed since then, publish the new state for review instead of merging. Merges from `main` and changes with no visible effect keep the approval.
3. Move the ticket to In Progress (004.2.7). If the PR needs changes, make them in its own workspace, never in the main checkout. Resolve conflicts and review threads, and get CI green on the latest commit.
4. Follow the remaining merge rules in `documentation/guidance/0004-ci.md`. Never merge a PR that only a person may merge (004.1.11). For a stack, merge the approved PRs from the bottom up and leave the others open.
5. Add the PR to the merge queue. `gh pr merge` does not work in this repository:

   ```sh
   id=$(gh pr view <number> --json id -q .id)
   gh api graphql -f query="mutation{enqueuePullRequest(input:{pullRequestId:\"$id\"}){mergeQueueEntry{position state}}}"
   ```

6. Watch the PR until it merges. If the queue removes it, fix the cause and queue it again.
7. Once it has merged, mark the review implemented with `pst pstdio.dev visual-reviews implemented --pr <number>`. The reviewer has no button for this.
8. Move the ticket to Done when no work remains. If something blocks the merge, report the blocker on the ticket.
