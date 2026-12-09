---
"planner": minor
---

Start ticket work with `pst pstdio.planner start-work --ticket <ticket>`. It always starts, uses a Git worktree when the project folder can host one and otherwise the project folder, and returns warnings for unfinished prerequisites and open requests. Hand-ins and reviews are now Activity entries on the ticket, and opening or closing a request adds an Activity entry too. Auto Build, run-attempt, run-review, next-tickets and the attempt, review-thread, stack and delivery commands are removed; earlier attempts become one summary comment per ticket on first open. The target branch setting is now free text.
