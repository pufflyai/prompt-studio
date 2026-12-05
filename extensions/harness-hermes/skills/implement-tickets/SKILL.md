---
name: implement-tickets
description: "Start implementation of launchable tickets within capacity. Use when supervising a project when next-tickets lists start actions and a slot is free."
metadata:
  version: 0.1.0
---

1. `pst pstdio.planner next-tickets` with the filters from the standing instructions.
2. While `capacity.running < capacity.limit`, take the first ticket with action `repair`, then `resume`, then `start`.
3. `pst pstdio.planner dispatch --ticket PS-12`. On `wait`, read the reason and move on; do not retry.

4. End your turn. You are woken when an implementation session finishes or the ticket changes.
