# Decision Book

Use Decision Book to propose ideas, record choices and understand why a project changed. The project keeps shared rules in `docs/decision-book/book.json`. Prompt Studio stores workspace ideas, reviews, amendments and conflicts separately.

## Get started

Run `pst extensions add pstdio.decision-book` in your local project to install and enable Decision Book. In a project without a book, run the following commands from its folder to create a first chapter and open the book.

```sh
pst pstdio.decision-book initialize --title "Mission"
pst pstdio.decision-book open
```

If the project already has a book, open **Decision Book** in the sidebar. The default workspace is used unless you select another one with `pst pstdio.decision-book workspace select --workspace-id <workspace-id>`. Choose a writable local workspace to make changes.

The book is one file in the project folder, and the extension reads and writes it directly. It does not use Git. Applying a change saves it to `book.json` at once, whether or not the folder is a repository. Each rule’s `accepted` or `proposed` status says whether it is decided.

An idea becomes a decision when accepted. **Decisions** lists accepted rules and workspace decisions. **Ideas** includes proposed rules and unaccepted workspace ideas. Decisions starts grouped by **Hierarchy**. Ideas starts with **Grouping → None**. Each entry has a permanent number. IDEA-002 becomes D-002 on acceptance. Reopening it restores IDEA-002. Both labels find the same entry. The extension derives these entries from the current book on each read. An open page checks for changes every five seconds, so direct edits to `book.json` appear without a reload.

Once the book has an accepted entry, the **Decisions** hierarchy shows **Core**, **Extensions** and **Workbench**, including empty groups until you search or filter. The list and detail view show **Category** separately from the ID. Use **Filter → Category** to narrow the list. A rule inherits its chapter’s category. Chapter headings show the title and entry count in chapter order. Workspace items without a group show **Unassigned**. A workspace decision can appear under its own group and domain even when it links to a rule in another group.

Each tab remembers grouping, filters, sorting, visible properties and collapsed groups in the selected workspace. A chapter page keeps its own settings. Search text is temporary.

**Guidelines** shows the numbered Markdown files in `docs/guidance`, with the “When to use” text from the table in `AGENTS.md`. The files are the only copy. Edit them in the project folder.

Search globally by reference, title or text. Selecting an entry opens its detail in the side panel. Ideas open as unpinned previews. Pin an idea to keep it open while browsing others. **References** collects links to rules, related entries and pull requests. History shows local event times.

Choose **Suggest an idea** at the right of the tabs or **Discuss in chat** on an entry. Both open an unsent draft. Ask in chat to create, amend, move or remove rules. Describe the context, choice and expected outcome for a first-time reader. Include tradeoffs and alternatives when known.

People and agents use the same public commands. `read --query` searches intent, and `get --reference` retrieves a rule or workspace entry with its category. The `displayId` and `category` fields show the label and category. Use the stable `id` or rule `ref` for changes. Rule links use the `rule` resource and `resolve rule --reference` command. `book validate` and `book import` support complete-book changes with schema, reference, retired-identity and target-digest checks.

## Upgrading an existing workspace

The release does not convert the repository prototype’s private records. Before switching, save any ideas you want to carry over. Recreate them in the new book so they have a stable record ID.

Rule links now use `D-002` or `IDEA-002` and the `rule` resource. Update links that use RB or RBE references. The extension stores amendments under `amendment`. Older `suggestion` records remain in workspace storage and do not appear in the amendment list. To carry over a pending change, review it in the previous version and recreate it against the current rule references.

## Review an idea

Open any entry in **Ideas** to review it. When an agent has asked a question, the **Review** section on the idea’s detail page shows the agent’s context and the available answers. If the agent recommended a choice, it comes first and is already selected. Close the idea without submitting to leave it for later.

- Submitting **Accept** or **Discard** changes the book at once.
- **Use the alternative** and **Other** save the answer for the agent to act on.

If the agent named its session, Prompt Studio sends it the answer. The question and answer stay in the entry’s history. If the idea or the book changed since you read it, check the new text before submitting again. For an idea with a Canvas design or a rule replacement, use the separate **Accept** button on the same page to complete the required checks. The session that asked is not told about that acceptance, so it checks the status with `get --reference` or `read --query`.

## Decision review

Open **Decision Book → Ideas** to start. Reviews and history belong to the selected workspace.

### Try a review

1. Choose **Suggest an idea** and describe a proposal to replace a clause. Ask the agent to link the rule and quote the exact clause. Visual proposals require a repository-relative `*.canvas.tsx` design. Enable UI Canvas and run `bun x pstdio-canvas watch` from the repository root to inspect it.
2. Look for an orange fork in **Ideas**. Open the idea and follow the rule link under **References**. Use **Discard** to remove it or **Accept** to record a decision. Inspect any linked Canvas before confirming. Accepting a competing proposal also changes the rule.
3. To change a rule in chat, ask the agent to show the proposed change first. It applies the change with `amendments apply` after you approve. The accepted rule stays in force until then.

### Manage ideas and decisions

- Use **Revisit decisions** to review accepted entries. Discard, Skip and the chat icon stay in the footer. Skip leaves history untouched. The chat icon opens an unsent discussion.
- **Discard** and **Discard alternative** open a confirmation. Confirm to apply it at once. Removing a rule also updates incoming references and retires its ID. If the entry or book changed since you opened it, refresh and try again.
- Discarded workspace entries retain history. Restore the entry under **Ideas → Filter → Status → Discarded** to recover its prior acceptance.
- **Accept** on a proposed rule asks for confirmation, then marks it accepted in `book.json` at once. No agent is involved. If the book changed since you opened it, refresh and try again.
- **Switch to this idea** prepares a chat draft.
- In **Decisions**, use **Display → Group by** to choose **Hierarchy**, **Domain** or **Date**. Rules in a chapter stay in reference order.
- In **Ideas**, use **Display → Grouping** to choose **None**, **Hierarchy**, **Domain** or **Date**. Choose **Sort by → Creation date** or **Last activity**, then set **Direction** to **Newest first** or **Oldest first**. Creation date uses the original proposal or idea capture time. Undated entries come last. Under **Properties**, toggle **Domain** and **Date**.
- **Collapse all** and **Expand all** appear only when groups exist.
- Open a decision to verify submitted evidence or request a fix. Evidence is part of the decision’s history. If the Canvas changed, choose **Reopen for design review** to return it to Ideas.
- Visual approval and verification require the default project workspace and a successful Canvas build with a matching ID and at least one frame. The review digest covers the built preview revision and the linked file.
- **Conflicts** shows implementation mismatches and disagreements between accepted decisions. A proposal that challenges a rule stays in Ideas until accepted. An accepted disagreement appears while the original clause remains in force. A requested implementation fix remains until successful verification or withdrawal.

## Agent workflow

A proposal requires a self-contained `context` and an action with an outcome in `choice`. Use `ref` for the primary rule and `refs` for additional rules. Only the primary rule can be targeted by a clause replacement. Include verified links in `pullRequests`.

Read accepted rules first. Consult working decisions for the same scope before proposing work. A proposed rule, local approval, audit verdict or correction never overrides accepted intent.

```sh
pst pstdio.decision-book read --query tabs
pst pstdio.decision-book get --reference "D-042"
pst pstdio.decision-book decisions capture --workspace-id <workspace-id> --idea "Keep every tab reachable"
```

Use the record ID returned by `decisions capture` for later commands, even after approval. Read the current history length before each change. An agent can submit an implementation for human verification with a revision and a concrete observation.

```sh
pst pstdio.decision-book decisions change --workspace-id <workspace-id> --id D-001 --version 2 --change '{"type":"submit","revision":"build-42","evidence":"At 280px, the active tab stayed visible and Settings opened from the overflow menu."}'
```

To place a workspace idea or decision in the hierarchy, use `decisions change` with `--change '{"type":"group","group":"Workbench"}'`. This records the move without changing the proposal, approval or linked rules. Entries without an assigned group appear directly under their domain.

A new workspace entry and a new rule draft draw numbers from the same sequence. There may be gaps when drafts are abandoned. For direct edits, check the current book, retired IDs, pending additions and workspace entries before assigning a new number.

`get` includes local decisions and feedback linked to the rule. `read --query` also searches decision history. Use `decisions change` with the workspace ID, decision ID, version (history length) and a JSON change from [the action schema](src/decisions.ts). Stale changes require a fresh read. Agents can propose a design and submit evidence. Visual sign-off happens in the dashboard.

Request a review on the detail page of an open idea. Say what the person needs to know and does not find in the idea, such as what waits for the answer. `--recommend` takes `accept`, `alternative` or `discard`. With `--session-id`, the session is told the answer. Requesting another review of the same idea replaces the text of a waiting review. Only a person can answer, in the dashboard.

```sh
pst pstdio.decision-book review add --id "IDEA-042" --context "The next ticket needs this." --recommend accept --session-id "$PSTDIO_SESSION_ID"
pst pstdio.decision-book review list
pst pstdio.decision-book guidelines --id 0005
```

`review list` shows waiting reviews, and answers to ideas that are still open. Add `--id` for every review of one idea.

To report an implementation mismatch, use the accepted entry’s storage ID and the observed behavior. Add `--other <decision-id>` for a disagreement with a second accepted decision. Check both choices first. Use `read` to find the report ID and resolve it after checking the correction.

```sh
pst pstdio.decision-book conflicts report --workspace-id <workspace-id> --decision "D-042" --evidence "The active tab disappears at a width of 280 pixels."
pst pstdio.decision-book conflicts resolve --workspace-id <workspace-id> --id <report-id>
```
