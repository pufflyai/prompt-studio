---
name: refine-tickets
description: "Refine draft or thin tickets so they become launchable. Use when supervising a project when nothing is launchable and drafts lack scope, files or acceptance criteria."
metadata:
  version: 0.1.0
---

1. Find candidates: `pst pstdio.planner list-tickets --status <draft or backlog status>` and `pst pstdio.planner next-tickets` waiting reasons.
2. Pick at most three tickets whose standing instructions allow refinement.
3. For each, follow the `refine-ticket` skill: `pst pstdio.planner pull-ticket --id PS-12`, research, edit, then push the ticket back as that skill describes.

4. Leave product decisions to the person: say what is unclear in your reply instead of inventing it.
