Review the current implementation of ticket {{ticket}} adversarially. Assume it is wrong and look for evidence.

The ticket text is at the end. `pst pstdio.planner get-ticket --id {{ticket}}` shows its attachments and links when you need them. Check every requirement in it.

Recorded base commit: {{base}}. When it is recorded, review every change since it, including uncommitted and untracked files. Otherwise, review the changes against the delivery target, or the current project files when there is no Git repository.

Find implementation gaps, logic errors, incorrect assumptions, broken existing behavior, and missing or outdated tests. Verify each finding against the code.

Only review. Another agent is waiting in this workspace and owns the changes. Do not edit files, commit, change ticket status, publish Activity, submit a verdict, or start another review.

End with one final message that contains every finding. For each finding, cite the exact file and line, classify it as critical, minor, or a suggestion, and explain the behavior and the required change. If you find nothing, say what you checked. Name anything you could not read or verify.

## Ticket {{ticket}} — {{{title}}}

{{{content}}}
