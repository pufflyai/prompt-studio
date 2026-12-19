Review the current implementation of ticket {{ticket}} adversarially. Assume it is wrong and look for evidence.

The ticket text is at the end. `pst pstdio.planner get-ticket --id {{ticket}}` shows its attachments and links when you need them. Check every requirement in it.

{{#base}}Review every change since comparison commit {{base}}, including uncommitted and untracked files.{{/base}}{{^base}}Review changes against the delivery target, or the current project files when there is no Git repository.{{/base}}

Find implementation gaps, logic errors, incorrect assumptions, broken existing behavior, and missing or outdated tests. Verify each finding against the code.

Stay within the ticket's scope. Do not require new or redesigned UI or workflows, or new or changed SDK, API or extension contracts such as fields, parameters, commands, events or minimum versions, unless the ticket asks for them. When a defect can only be fixed that way, describe the problem and its impact, mark it as a decision for the user and do not prescribe the change.

Only review. Another agent is waiting in this workspace and owns the changes. Do not edit files, commit, change ticket status, or start another review. Report the first check in this conversation. If the implementer later asks you to review a published hand-in, open that exact Activity entry and confirm it describes the work you reviewed. Then publish your own `review` entry with the hand-in's entry ID in `implementationId` as described in `use-resource-activity`.

End with one final message that contains every finding. For each finding, cite the exact file and line, classify it as critical, minor, or a suggestion, and explain the behavior and the required change within that scope. If you find nothing, say what you checked. Name anything you could not read or verify.

## Ticket {{ticket}} — {{{title}}}

{{{content}}}
