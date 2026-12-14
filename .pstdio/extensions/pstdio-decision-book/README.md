# Decision Book

Decision Book lets people and agents propose, review and revisit product decisions. Workspace history belongs to `pstdio.decision-book`. The repository rules stay in [book.json](../../../documentation/requirement-book/book.json).

Run `bun install --frozen-lockfile` from the checkout, then open it as a local Prompt Studio project. Prompt Studio discovers Decision Book from `.pstdio/extensions/pstdio-decision-book`.

```sh
pst pstdio.decision-book workspace select --workspace-id <workspace-id>
pst pstdio.decision-book open
```

An idea becomes a decision when accepted. **Decisions** groups accepted rules and workspace decisions by chapter or domain. **Ideas** includes proposed rules and unaccepted workspace ideas. Every versioned entry keeps its RB or RBE reference. The extension derives these entries from the current book on each read.

Search globally by reference, title or text. Selecting an entry opens its detail in the side panel. Right-click a panel tab and choose **Open as page** to see its breadcrumb and copy its link. **References** collects links to rules, related entries, pull requests and definitions in the **Glossary**. History shows local event times. For versioned entries, **Recorded in Git** shows when Git recorded the current status line. The original review time may differ. Uncommitted status changes have no Git timestamp.

Choose **Suggest an idea** at the right of the tabs or **Discuss in chat** on an entry. Both open an unsent draft. Ask in chat to create, amend, move or remove rules. Use the [decision writing guide](../../../documentation/requirement-book/README.md#writing-decisions-for-a-first-time-reader) to describe context, choice and outcome. Include tradeoffs and alternatives when known.

Links owned by the former Requirement Book extension still require that extension. Search the RB or RBE reference in Decision Book to get a new link. Chapters have their own resource pages.

Evidence in decision reviews is supplied by the implementer.

People and agents use the same public commands. `read --query` searches intent, `get --reference` retrieves one rule, and `read --revision accepted` reads the configured target branch. `book validate` and `book import` support complete-book changes with schema, reference, retired-identity and target-digest checks. Import refuses surviving legacy requirement authorities.

## Decision review

Open **Decision Book → Ideas** to start. The dashboard saves decisions per workspace. The Canvas demo uses in-memory examples. If you have an older installed Requirement Book, disable it in Extensions. Its private records stay in its own storage and are not automatically copied to Decision Book.

### Try a review

1. Choose **Suggest an idea** and describe a proposal to replace a clause. Ask the agent to link the rule and quote the exact clause. Visual proposals require a repository-relative `*.canvas.tsx` design. Enable UI Canvas and run `bun x pstdio-canvas watch` from the repository root to inspect it.
2. Look for an orange fork in **Ideas**. Open the idea and follow the rule link under **References**. Use **Discard** to propose removal or **Accept** to record a decision. Inspect any linked Canvas before confirming. Accepting a competing proposal also stages a rule amendment.
3. In **Pending changes**, choose **Compare** to inspect the proposed changes. Select the proposals to apply and choose **Request change**. This starts one agent session for the selection. Reconcile stale content before application. The accepted rule stays in force until the change is merged.

### Manage ideas and decisions

- Use **Revisit decisions** to review accepted entries. Discard, Skip and the chat icon stay in the footer. Skip leaves history untouched. The chat icon opens an unsent discussion.
- **Discard** and **Discard alternative** open a confirmation. Confirm to add the proposal to **Pending changes**. The entry stays unchanged until the proposal is applied. A rule removal includes updates to incoming references. Choose **Undo** to withdraw a pending workspace discard. A workspace discard applies to the version you reviewed. Changing that entry invalidates its pending request.
- Applied workspace discards retain history. Restore the entry under **Ideas → Filter → Status → Discarded** to recover its prior acceptance.
- Accepting a versioned proposal and choosing **Switch to this idea** prepare chat drafts.
- Use **Display** to regroup decisions by domain or date. An accepted IDEA-094 becomes D-094. Open a decision to verify submitted evidence or request a fix. Evidence is part of the decision’s history. If the Canvas changed, choose **Reopen for design review** to return it to Ideas.
- Visual approval and verification require the default project workspace and a successful Canvas build with a matching ID and at least one frame. The review digest covers the built preview revision, linked file and the two local implementation files for the tabs example.
- **Conflicts** shows implementation mismatches and disagreements between accepted decisions. A proposal that challenges a rule stays in Ideas until accepted. An accepted disagreement appears while the original clause remains in force. A requested implementation fix remains until successful verification or withdrawal.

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


To report an implementation mismatch, use the accepted entry’s storage ID and the observed behavior. Add `--other <decision-id>` for a disagreement with a second accepted decision. Check both choices first. Use `read` to find the report ID and resolve it after checking the correction.

```sh
pst pstdio.decision-book conflicts report --workspace-id <workspace-id> --decision "RB 4.A.5" --evidence "The active tab disappears at a width of 280 pixels."
pst pstdio.decision-book conflicts resolve --workspace-id <workspace-id> --id <report-id>
```
