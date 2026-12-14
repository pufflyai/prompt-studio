# Requirement book

[book.json](book.json) is the sole product-requirement authority for this repository revision. Read **RB1 — Mission and product boundaries** before making product decisions. The [migration ledger](migration.md) maps former PRDs and guidance sections to stable rule identities without repeating their requirements.

Run `bun install --frozen-lockfile` in the checkout, then open it in Prompt Studio LOCAL. The project discovers the [Decision Book extension](../../.pstdio/extensions/pstdio-decision-book/README.md) from the checkout. Enable the checkout copy in Extensions. If an installed Requirement Book is also enabled, disable it there. Its private records remain separate. [Try a review](../../.pstdio/extensions/pstdio-decision-book/README.md#try-a-review) to see an idea move through Canvas review into the book.

Open Decision Book to inspect accepted rules in Decisions and proposed rules in Ideas. Accepted intent reads the target branch; it will contain the book only after repository review and merge. Different Git revisions are review states, not independently editable authorities.

Each rule has a stable reference, chapter, L0–L3 detail level, statement, status, governing/related references and acceptance conditions. `accepted` describes governing intent in this revision; it does not mean implemented, released or verified. `proposed` retains unaccepted plans and source-derived candidates. Do not silently promote these while importing them.

People and agents use the same public commands:

```sh
pst pstdio.decision-book read --query "Mission and product boundaries"
pst pstdio.decision-book get --reference 'RB 1.A.3'
pst pstdio.decision-book read --revision accepted
```

The underlying JSON can be read directly without a running extension. Edit it once on a working branch; validate schema and references before preparing a PR. Keep procedures in guidance and guides, API usage in references, and decision rationale in ADRs. Link those documents to governing book entries instead of copying policy back into them.

Use global search to open an idea, decision or chapter. Each rule appears once under its original reference. Expand a chapter to see its decisions. Select an idea, decision or conflict to read the details in the side panel. Right-click its tab and choose **Open as page** for the full breadcrumb.

Use **Suggest an idea** at the right of the tabs or **Discuss in chat** on an entry to draft changes. Review proposals and competing ideas in **Ideas**. Accepting an idea makes it a decision. **Conflicts** lists implementation mismatches and disagreements between accepted decisions. Follow **References** to linked entries and definitions of project terms in the **Glossary**. Compare proposed ADD, AMEND, MOVE and REMOVE operations in **Pending changes**. Select one or more proposals and choose **Request change** to start a single session for those changes. Applying writes to a working branch. It does not commit, merge or accept the change.

Decision Book records implementation evidence submitted through the decision command and visual review outcomes in workspace records. Automatic evidence checks are outside the prototype. Decisions display the original accepted or proposed status. Use the CLI to read a specific workspace or the target branch.

For bulk imports, put a complete authored book under `.pstdio/extension-storage/pstdio.decision-book/imports/`, run `book validate --path imports/<name>.json`, then `book import --path imports/<name>.json --workspace-id <id> --expected-digest <digest>`. Import checks the whole book and target revision, rejects surviving legacy requirement authorities, and preserves the accepted branch.

The initial project analysis and its limits remain in the saved PS-104 project-book report. No provider authentication, production performance qualification or full Cloud recovery acceptance is inferred from the population work.

Core chapters and rules use `RB` (for example, `RB1` and `RB 1.A.1`). Extension chapters and rules use `RBE` (for example, `RBE16` and `RBE 16.A.1`). Chapter numbers remain unchanged. Rule identities survive moves within their group; moving intent between Core and Extensions requires an explicit removal and addition with updated references. Former prototype extension references are retired.

## Writing decisions for a first-time reader

Agents must write each decision so a person who has never used the product can understand and evaluate it without opening a ticket or reading code. A decision is worth recording when it changes what someone experiences, constrains future work or would be costly to reverse.

1. Name the affected workflow and the choice in the title. In the required `context` field, introduce the people involved, where they are working, what they are trying to do and what happens today. Explain unfamiliar terms on first use. Give a concrete example that shows the trigger and the consequence.
2. Write the `choice` as “Do X so that Y.” Describe what the person will see or be able to do after the change. Include the relevant edge case and how a reviewer can check it. For a new screen or visual system, link a working Canvas preview.
3. Link every applicable rule, verified pull request and supporting resource. Read the source before describing what it changed. Keep observations separate from proposals. If important facts are missing, save a draft and identify what is unknown. A link provides deeper detail. The explanation must stand on its own.
4. Include tradeoffs and alternatives only when they help someone evaluate a real choice. Before requesting review, read the entry without its links. Can a new reader explain who has the problem, when it happens, why it matters and how to recognize the fix?

### Example

**Keep ticket titles visible in narrow lists**

Planner is where a team tracks work. Each request is called a ticket. Its row shows a title such as “Fix sign-in on mobile” and small labels for details like status and priority. Opening another panel can leave so little room that the labels displace the entire title. Someone looking at two tickets with the same status then has to open each one to tell them apart.

Move the labels into a (…) menu before they crowd out the title so that the reader can still identify each request. When a label has keyboard focus, move focus to the menu button as the row shrinks. To check the result, narrow the list with a label focused, then open the menu using the keyboard.

[Related pull request #2910](https://github.com/pufflyai/prompt-studio/pull/2910)
