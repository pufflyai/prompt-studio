# Decision Book

Decision Book lets people and agents propose, review and revisit product decisions. Workspace history belongs to `pstdio.decision-book`. The repository rules stay in [book.json](../../../documentation/requirement-book/book.json).

Run `bun install --frozen-lockfile` from the checkout, then open it as a local Prompt Studio project. Prompt Studio discovers Decision Book from `.pstdio/extensions/pstdio-decision-book`.

```sh
pst pstdio.decision-book workspace select --workspace-id <workspace-id>
pst pstdio.decision-book open
```

The Decisions view groups every versioned rule by Core or Extensions and chapter alongside workspace decisions. Expand a chapter to see its decisions. Use a row’s chevron to read the description and governing references inline. Ideas and decisions share a list renderer and detail card. Tradeoffs and Alternatives show saved text and active competing ideas. History includes the source status and workspace amendments. Use Edit rule to propose changes to the tradeoffs or alternative. Discarding a versioned alternative creates a reviewable amendment. Search automatically expands matching chapters. A rule keeps its RB or RBE reference, content and accepted or proposed status. The extension derives these decisions from the current book on each read. No manual import is needed.

Use Prompt Studio search to find an idea or decision by reference, title or text. Ideas and decisions open in the side panel. Idea tabs stay pinned so you can inspect a linked decision while drafting. An orange fork marks an idea that conflicts with a rule. Right-click the panel tab and choose **Open as page** to see its breadcrumb and copy its link. Use the Decision Book breadcrumb to return to the list. Capture new proposals in **Ideas** and review disputed rules and pending changes in **Conflicts**.

Use the Decision Book ▾ menu to create a rule or chapter. Categorical fields use single-select dropdowns. Review exact before and after comparisons for rule changes. Choose **Propose removal** to review removal and incoming reference updates together. Stale targets require reconciliation. Applying writes only to a writable working branch; it does not commit, create a PR, merge or accept intent. Removed references stay retired; same-group movement preserves identity.

Links owned by the former Requirement Book extension still require that extension. Search the RB or RBE reference in Decision Book to get a new link. Chapters have their own resource pages.

Evidence in decision reviews is supplied by the implementer. Cancel and Escape retain authoring drafts; explicit discard clears them.

People and agents use the same public commands. `read --query` searches intent, `get --reference` retrieves one rule, and `read --revision accepted` reads the configured target branch. `book validate` and `book import` support complete-book changes with schema, reference, retired-identity and target-digest checks. Import refuses surviving legacy requirement authorities.

## Decision review

Open **Decision Book → Ideas** to start. The dashboard saves decisions per workspace. The Canvas demo uses in-memory examples. If you have an older installed Requirement Book, disable it in Extensions. Its private records stay in its own storage and are not automatically copied to Decision Book.

### Try a review

1. Enable UI Canvas in the project and run `bun x pstdio-canvas watch` from the repository root.
2. In **Ideas**, choose **Try the tabs example**. This creates one real proposal when the tab rule still contains the original clause. You can also use **Suggest an idea** to write your own draft.
3. In **Conflicts**, open the proposal and follow the rule link. Use **Use proposal** to open its Canvas. Select the frame, choose **Narrow** and open the overflow menu. Close the preview and confirm only after checking the design.
4. Return to **Conflicts** to inspect the proposed amendment. Approving a decision leaves the rule unchanged until someone applies the change to the working branch and merges it. Open **Decisions** to find the decision and its history.

### Manage ideas and decisions

**Discard idea** removes a saved draft or an unapproved proposal from the active list. Unsaved edits are dropped. Choose **Restore idea** immediately, or choose **Ideas → Filter → Status → Discarded** and **Restore idea** later. Restoration keeps the same ID, saved text, history and previous review stage. Approved decisions can be retired.

1. In **Ideas**, use the plus button to capture a draft. Filter by Draft or Ready for review, domain or source. Ticket reviews appear in the same list. Choose one domain for the proposal. **Cancel** discards unsaved edits and preserves the saved draft. Write the context and the proposed action using the [decision writing guide](../../../documentation/requirement-book/README.md#writing-decisions-for-a-first-time-reader). Tradeoffs and alternatives are optional. **Discard alternative** removes the alternative without discarding the idea or changing approval. History retains the original proposal. **Switch to this idea** opens a new proposal with the previous choice as its alternative.
2. Select **New view** or **Visual system** for visual work. Link a repository-relative `*.canvas.tsx` source. Run `bun x pstdio-canvas watch` from the repository root and enable UI Canvas to open linked designs. Check that the project Canvas build comes from your selected workspace. **Decision Book / Tab overflow** demonstrates resizing, selection and the overflow menu. **Decision Book / Ideas** demonstrates the workflow.
3. Open any proposal in **Ideas**. Swipe the heading on touch or use the buttons. Rejection needs a reason. Use **Revisit old decisions** to go through the oldest approvals first. Keep records a new review, Later skips one item for this round, and Retire requires a reason. Visual approval and verification open the linked Canvas in the dashboard and require explicit confirmation. The inline example is illustrative. Review requires a successful Canvas build with a matching ID and at least one frame. The review digest covers the built preview revision, the linked file and, for the tab example, its two local implementation files. It cannot certify rendering, a full import graph or human identity.
4. Use **Link rule** to add references. The chips at the bottom open the linked rules. To flag a conflict, select the affected rule and quote the exact clause. In **Conflicts**, follow the rule link in the alert to read it in context. Choose **Resolve conflict**, then **Keep current rule** to close the proposal with a reason or **Use proposal** to review and approve the proposed change. Approving the change saves a local decision and drafts a rule amendment together. Choose **Review changes** in **Conflicts** to compare the amendment with the current rule. The accepted rule stays in force until the change is merged.
5. **Decisions** starts in hierarchy order. Under **Display**, choose **Domain** or **Date** to regroup by subject or last activity. The numeric part of an idea ID stays with the approved decision, so IDEA-094 becomes D-094. Remove the status filter to include closed decisions and ticket reviews. When an implementer submits evidence through the decision command, open the decision to verify the result or request a fix. Retirement affects the local decision only. If the Canvas changed after approval, choose **Reopen for design review** to return the decision to Ideas with its history intact.
6. The demo includes sample ticket reviews in **Ideas**. Agree, delegate or correct each choice. Delegation records a preference and grants no permissions.

## Agent workflow

Read the [first-time reader guidance](../../../documentation/requirement-book/README.md#writing-decisions-for-a-first-time-reader) before proposing a decision. A proposal requires a self-contained `context` and an action with an outcome in `choice`. Use `ref` for the primary rule and `refs` for additional rules. Only the primary rule can be targeted by a clause replacement. Include verified links in `pullRequests`.

Read accepted rules first. Consult working decisions for the same scope before proposing work. A proposed rule, local approval, audit verdict or correction never overrides accepted intent.

```sh
pst pstdio.decision-book read --revision accepted --query tabs
pst pstdio.decision-book get --reference "RB 4.A.5"
pst pstdio.decision-book decisions capture --workspace-id <workspace-id> --idea "Keep every tab reachable"
```

Use the record ID returned by `decisions capture` for later commands, even after approval. For instance the UI displays D-001 for the approved IDEA-001. Read the current history length before each change. An agent can submit an implementation for human verification with a revision and a concrete observation.

```sh
pst pstdio.decision-book decisions change --workspace-id <workspace-id> --id IDEA-001 --version 2 --change '{"type":"submit","revision":"build-42","evidence":"At 280px, the active tab stayed visible and Settings opened from the overflow menu."}'
```

Working `get` includes local decisions and feedback linked to the rule. Working `read --query` also searches decision history. Use `decisions change` with the workspace ID, decision ID, version (history length) and a JSON change from [the action schema](src/decisions.ts). Stale changes require a fresh read. Agents can propose a design and submit evidence. Visual sign-off happens in the dashboard.
