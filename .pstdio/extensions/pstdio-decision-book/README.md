# Decision Book

Decision Book lets people and agents propose, review and revisit product decisions. Workspace history belongs to `pstdio.decision-book`. The repository rules stay in [book.json](../../../documentation/requirement-book/book.json).

Run `bun install --frozen-lockfile` from the checkout, then open it as a local Prompt Studio project. Prompt Studio discovers Decision Book from `.pstdio/extensions/pstdio-decision-book`.

```sh
pst pstdio.decision-book workspace select --workspace-id <workspace-id>
pst pstdio.decision-book open
```

The four workbench tabs are **Decisions**, **Ideas**, **Conflicts** and **Pending changes**. Decisions groups every versioned rule by Core or Extensions and chapter alongside workspace decisions. Expand a chapter to see its decisions. Searching reveals matching chapters. Each rule keeps its RB or RBE reference, content and accepted or proposed status. The extension derives these decisions from the current book on each read.

Use global search to find an idea or decision by reference, title or text. Selecting a list entry opens the detail in the side panel. Tradeoffs and Alternatives include competing ideas. History includes source status and workspace amendments. Idea tabs stay pinned while you inspect a linked decision. An orange fork marks an idea that conflicts with a rule. Right-click a panel tab and choose **Open as page** to see its breadcrumb and copy its link.

Choose **Suggest an idea** in the header or **Discuss in chat** on an entry. Both open an unsent draft. Ask in chat to create, amend, move or remove rules. Use the [decision writing guide](../../../documentation/requirement-book/README.md#writing-decisions-for-a-first-time-reader) to describe context, choice and outcome. Include tradeoffs and alternatives when known.

Links owned by the former Requirement Book extension still require that extension. Search the RB or RBE reference in Decision Book to get a new link. Chapters have their own resource pages.

Evidence in decision reviews is supplied by the implementer.

People and agents use the same public commands. `read --query` searches intent, `get --reference` retrieves one rule, and `read --revision accepted` reads the configured target branch. `book validate` and `book import` support complete-book changes with schema, reference, retired-identity and target-digest checks. Import refuses surviving legacy requirement authorities.

## Decision review

Open **Decision Book → Ideas** to start. The dashboard saves decisions per workspace. The Canvas demo uses in-memory examples. If you have an older installed Requirement Book, disable it in Extensions. Its private records stay in its own storage and are not automatically copied to Decision Book.

### Try a review

1. Choose **Suggest an idea** and describe a proposal to replace a clause. Ask the agent to link the rule and quote the exact clause. Visual proposals require a repository-relative `*.canvas.tsx` design. Enable UI Canvas and run `bun x pstdio-canvas watch` from the repository root to inspect it.
2. Open the proposal in **Conflicts**. Follow the rule link. Choose **Keep current rule** and give a reason to close it, or **Use proposal** to review and approve the change. Inspect any linked Canvas before confirming. Approval records a local decision and stages a rule amendment.
3. In **Pending changes**, choose **Compare** to inspect the proposed changes. Select the proposals to apply and choose **Request change**. This starts one agent session for the selection. Reconcile stale content before application. The accepted rule stays in force until the change is merged.

### Manage ideas and decisions

- **Discard idea** hides a draft or unapproved proposal. Choose **Restore idea** in the detail or find it later under **Ideas → Filter → Status → Discarded**. Restoration keeps the same ID, saved text, history and previous review stage.
- **Discard alternative** and **Switch to this idea** prepare chat drafts. Discarding an alternative retains the previous proposal in History.
- **Revisit decisions** in the header steps through workspace approvals and accepted rules. Keep, Later and Retire apply to workspace approvals. Discuss changes to versioned rules in chat.
- Under **Display**, choose **Domain** or **Date** to regroup decisions. Remove the status filter to include closed decisions and ticket reviews. An approved IDEA-094 becomes D-094. Open a decision to verify submitted evidence or request a fix. If its Canvas changed after approval, choose **Reopen for design review** to return the decision to Ideas with history intact.
- Visual approval and verification require a successful Canvas build with a matching ID and at least one frame. The review digest covers the built preview revision, linked file and the two local implementation files for the tabs example. It cannot certify rendering, a full import graph or human identity. The in-memory Canvas demo includes sample ticket reviews and the tab overflow example.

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
