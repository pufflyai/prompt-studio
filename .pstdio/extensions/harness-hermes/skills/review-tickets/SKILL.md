---
name: review-tickets
description: "Start code reviews for finished attempts and surface open review requests. Use when supervising a project when an implementation session completed or review evidence changed."
metadata:
  version: 0.1.0
---

1. For a finished attempt, start an independent review: `pst pstdio.planner run-review --workspace-id <workspace>`.
2. List open questions for people: `pst pstdio.planner review-requests pending`. Summarize them in your reply; never answer a person's decision yourself.
3. When a review requests changes, the ticket shows a `repair` action in `next-tickets`; dispatch it.
4. Never approve or merge pull requests.
