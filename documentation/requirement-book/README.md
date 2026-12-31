# Requirement book

[book.json](book.json) is the sole product-requirement authority for this repository revision. Read **RB1 — Mission and product boundaries** before making product decisions. The [migration ledger](migration.md) maps former PRDs and guidance sections to stable rule identities without repeating their requirements.

Read the JSON directly to check the requirements in this checkout. Preserve the existing RB and RBE references, statuses and links when editing it. An accepted requirement records product intent. A proposed requirement still needs a decision.

[Decision Book](../../extensions/pstdio-decision-book/README.md) is a separate extension available from PSX. It reads `docs/decision-book/book.json` in projects that use universal IDs. Installing it leaves this repository’s requirement book unchanged.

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
