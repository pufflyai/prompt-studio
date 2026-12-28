Read and follow this document before starting work:

- [Requirement book](documentation/requirement-book/README.md), then the Mission and product boundaries rules (RB1) in [the canonical book](documentation/requirement-book/book.json).

## Work guidance

Edit `AGENTS.md` only to add or remove guides. Put all other guidance changes in the relevant guide.

| Guide                                                                                   | When to use                                                                 |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [Design](documentation/guidance/0002-design.md)                                         | Changing UI or interaction patterns.                                        |
| [Nonfunctional requirements](documentation/guidance/0003-nonfunctional-requirements.md) | Planning changes or checking performance and resource limits.               |
| [Pull requests and CI](documentation/guidance/0004-ci.md)                               | Opening, reviewing, or finishing a PR, or investigating CI failures.        |
| [Testing and validation](documentation/guidance/0005-testing.md)                        | Every change, before choosing and running checks.                           |
| [Preview tours](documentation/guides/development/0025-preview-tours.md)                  | Before launching any local or Cloud review preview, prepare its tour.       |
| [Engineering](documentation/guidance/0006-engineering.md)                               | Before writing or changing code.                                            |
| [Contributing](documentation/guidance/0007-contributing.md)                             | Before writing a change or working with Git.                                |
| [Planning and documentation](documentation/guidance/0008-planning.md)                   | Writing plans, tickets, documentation, architecture decisions, or messages. |
| [Troubleshooting](documentation/guidance/0009-troubleshooting.md)                       | Diagnosing bugs, failed checks, unexpected behavior, or a blocked approach. |

## Rule references

- Cite product intent by its stable RB (Core) or RBE (Extensions) identity. Guidance procedure references use `document.section.rule`.
- Follow the [numbering format](documentation/guidance/0008-planning.md#5-rule-references).

## Review handoffs

- When your task produces a PR, you are done only when it is ready for review (or merged, if the user asked) and its ticket, if any, has the status that 004.2.7 requires (004.2.4). Move a ticket to In Review only when a person must review it. If no person must review the PR and you may merge it, merge it and move the ticket to Done. Before handing off any change, a fresh agent session or a person who did not write it must run an adversarial review of the final diff (004.1.13).
- Post handoffs for review or delivery as comments in the ticket’s Activity. Use [Action, Status, and Evidence](documentation/guidance/0008-planning.md#7-review-handoff-comments) and keep the comment to 80 words, excluding evidence links. Reserve Planner review requests for unresolved decisions that need an answer.
