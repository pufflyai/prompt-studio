# Needs attention

**Needs attention** collects decisions a person needs to make. Use a request only for an unresolved choice that the agent cannot settle from existing instructions or authority.

## Review several tickets

Open **Project Planning → Review Queue**. Choose **Review** on a ticket, answer its question and select **Submit answer**. For a task, use **Confirm completed**. After the last answer on a ticket, the queue selects another pending ticket. Use Tab and Enter to work through the queue with the keyboard.

The queue shows up to 25 active tickets with open requests, newest first. Use **Previous** and **Next** to change pages. A blocker or upcoming deadline alone does not put a ticket in the queue. Open **Needs attention** on the ticket to see earlier answers.

Drafts stay in this queue while you switch tickets. If an answer fails, correct it and submit again. Closing the queue or switching projects clears unsent drafts.

## Request a decision

Post handoffs for review or delivery as comments in the ticket’s Activity. Use the [review handoff format](../../../documentation/guidance/0008-planning.md#7-review-handoff-comments).

Identify the ticket in the title and keep request text to at most 80 words, excluding document links. Prefer **Problem**, **Solution**, and **Downside**, with one short sentence per part; use another structure when it makes the decision clearer. Include each choice’s main cost and a marked recommendation. Keep question and option labels short, without repeating the summary.

Use descriptive Markdown links to relevant documents or exact sections, such as the proposal, ADR, design, or report. Include as many relevant links as needed. Reuse existing documents and link evidence, background, and implementation detail instead of copying them into the request. The choice and essential trade-offs should be clear without opening the links.

Missing resources, credentials, access, reproduction details and non-decision actions use **Blocked** and a specific blocked reason: what is missing and what allows work to continue. Clear the reason when resolved. Dependency waiting belongs in dependency links. Routine assumptions and risk checklists do not by themselves need a request.

Planner owns the saved requests and answers used by card and milestone modals and the ticket page. Each request card shows its original creation date and time beneath the title, in your local time zone. This timestamp stays visible after the request is answered or cancelled. The numbered **Needs attention** bubble counts open or unreadable requests. “Review” here means a person's answer. Code reviews are `review` entries in the ticket's Activity; see [Starting work](0002-starting-work.md#hand-ins-and-reviews).

Opening a ticket from the Tickets board goes directly to its content, even when it has pending requests. Navigation does not wait for a review-request check. Use the **Needs attention** bubble or the ticket sidebar entry to read and answer requests.

## Request forms

A **decision** asks one or more questions using text, one choice, or several choices. Its response is `{"answers":{"<question-id>":"<answer>"}}`. A text or single-choice answer is a string; multiple-choice answers are arrays of choice IDs. Required answers must be present. Unknown questions, unknown choices, duplicates and wrong value types are refused.

Previously saved task confirmations and handoffs remain readable and answerable. A task response is `{"confirmed":true}`. The task API remains available for existing integrations; new agent guidance reserves requests for decisions.

## Lifecycle

1. `request-review` saves the request, updates the Needs attention count, and adds a ticket Activity entry. It does not start or continue an agent session.
2. A person or an agent answers with `review` or cancels with `review-requests cancel`. Schedules, automations, and event handlers cannot do either.
3. Each request has one current outcome: an answer or a cancellation. Saving it adds a ticket Activity entry. If the first answer races another answer or cancellation, the first write wins and the other caller sees the saved outcome.
4. When no open request is left on the ticket, the bubble shows the resolved count. Planner does not change the ticket status; the implementation agent updates it when it continues.

The request title, instructions, questions, and workflow context do not change after they are saved. To correct them, cancel the request and create a new one. Answers to one request never close another open request.

Choose **Open session** when you want to discuss a request with an agent. The first click starts a conversation or resumes the related session when it is linked to the ticket. Later clicks reopen that conversation without sending another prompt. You can answer the form without opening a conversation. The request's session link stays empty until you open it.

Decision forms stay editable after submission, with saved choices and text filled in. Change the answers and choose **Update answer** to save a revision. The same `review` command updates a saved decision from the CLI. Each revision is validated and replaces the current answer; when revisions race, the last saved revision is current. The request stays answered, so revising it does not pause work again. Cancelled requests stay closed. Task confirmations stay completed.

Saving a response records what the person decided. It does not change files, recover a session, or finish the ticket. Use the matching Planner command for that. Opening a request's chat does not record a response either.

Revising an answer does not undo actions already taken using the earlier answer. Open the linked chat if the agent needs to change ongoing work.

New requests need a ticket that is not done. Answers and cancellations still work after the ticket is done, because the work can finish before its request is answered. Deleting a ticket deletes its requests.

Answering or cancelling the last open request resolves pending input when no unreadable record remains. Tickets board attention counts open the Side Panel. Previous and Next show one pending request and its position, preserving each draft. Saving removes the resolved item and selects the next; a failed save preserves the draft and shows an inline error. A single request has no carousel controls. The ticket sidebar's **Needs attention** entry still opens the full page beside the ticket navigation. Both surfaces use the same question controls as questions an agent asks in chat: one step tab per question, with radio buttons or checkboxes for choices. Generic UI and CLI tag edits cannot create a false blocker or hide a real request.

## CLI

This example assumes the ticket has an attached `files/release-plan.md` and no agreed first-release audience.

```sh
pst pstdio.planner request-review --ticket PS-32 \
  --title 'PS-32 · Choose the first release audience' \
  --instructions '**Problem:** The export is ready, but its first release audience is undecided.

**Solution:** Release to the internal project first (recommended), or to everyone now.

**Downside:** An internal release delays wider access; releasing to everyone exposes more people to faults.

**Details:** [Release plan](files/release-plan.md).' \
  --request '{"kind":"decision","questions":[{"id":"audience","label":"Who should receive the first release?","required":true,"input":{"kind":"single-choice","options":[{"id":"internal","label":"Internal project first (recommended)"},{"id":"everyone","label":"Everyone now"}]}}]}'
pst pstdio.planner review --request-id <id> --response '{"answers":{"audience":"internal"}}'
```

Read, cancel, or open requests:

```sh
pst pstdio.planner review-requests list --ticket PS-32 --open-only
pst pstdio.planner review-requests read --request-id <id>
pst pstdio.planner review-requests cancel --request-id <id> --reason 'The release scope changed.'
pst pstdio.planner review-requests open --request-id <id>
```

Each read returns the request with its derived `state` (`open`, `answered`, or `cancelled`), its `outcome`, and an `outcomeText` summary.

## Storage

Requests live in the `planner-review-requests` collection. Outcomes live in `planner-review-request-outcomes`, one per request, under the request ID. A request without an outcome is open. The design is recorded in [ADR 0068](../../../documentation/adrs/0068-planner-owns-review-requests.md).

Legacy free-text requests are not inferred as actionable requests. Inspect the ticket for a genuine unresolved decision. If one exists, create a structured request with concrete instructions and questions. Otherwise no review input is needed.

Board and CLI reads derive pending input and counts from current requests, including on archived and completed tickets. Request changes refresh readers without rewriting ticket tags. The storage upgrade removes the old Needs attention tag option and its ticket references, while preserving custom flag options and request history.

Unreadable request or outcome records remain visible and keep work paused. Ask your project maintainer to restore the named record and its outcome from a known-good backup through the public extension storage API, then reopen the ticket. Reconciliation does not delete or mark a broken record as answered.

*Updated at: 2026-12-09*
