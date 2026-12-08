---
name: sweep-stuck-work
description: "Find and unstick attempts that stopped making progress. Use when supervising a project on a stalled reminder or when a worker session failed or disconnected."
metadata:
  version: 0.1.0
---

1. `pst pstdio.planner next-tickets`: tickets with `repair`, `resume`, `update-stack` or `recover-workspace` are stuck work Planner can restart. Dispatch them with `pst pstdio.planner dispatch --ticket <id>`.
2. For an attempt whose state looks wrong, run `pst pstdio.planner reconcile-attempt --workspace-id <id>` once.
3. Tickets waiting on a person (open review request, blocked reason) stay as they are; list them in your reply.
