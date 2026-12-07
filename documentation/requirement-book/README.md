# Requirement book

[book.json](book.json) is the sole product-requirement authority for this repository revision. Read **RB1 — Mission and product boundaries** before making product decisions. The [migration ledger](migration.md) maps former PRDs and guidance sections to stable rule identities without repeating their requirements.

Run `bun install --frozen-lockfile` in the checkout, then open it in Prompt Studio LOCAL. The project discovers the [Requirement Book extension](../../.pstdio/extensions/pstdio-requirement-book/README.md) from the checkout. If the project already uses an installed copy, enable the checkout copy in Extensions. The source path in the extension details identifies the copy. Keep any local edits from the older folder before removing it.

Open Requirement book and select a workspace containing this book to inspect its working source. Accepted intent reads the target branch; it will contain the book only after repository review and merge. Different Git revisions are review states, not independently editable authorities.

Each rule has a stable reference, chapter, L0–L3 detail level, statement, status, governing/related references and acceptance conditions. `accepted` describes governing intent in this revision; it does not mean implemented, released or verified. `proposed` retains unaccepted plans and source-derived candidates. Do not silently promote these while importing them.

People and agents use the same public commands:

```sh
pst pstdio.requirement-book read --query "Mission and product boundaries"
pst pstdio.requirement-book get --reference 'RB 1.A.3'
pst pstdio.requirement-book read --revision accepted
```

The underlying JSON can be read directly without a running extension. Edit it once on a working branch; validate schema and references before preparing a PR. Keep procedures in guidance and guides, API usage in references, and decision rationale in ADRs. Link those documents to governing book entries instead of copying policy back into them.

Use the native Requirement book ▾ menu to create a rule, chapter or finding. Rules, chapters, findings and suggestions are independently searchable resources with distinct icons. Rule suggestions expose ADD, AMEND, MOVE and REMOVE changes. Apply writes only to a working workspace; it does not commit, merge or accept the change.

Evidence collection, observations and automatic evidence checks are outside the local prototype. Findings and suggestions remain available. Level and intent status remain in canonical files without badges in the reading view. Choose the working book by workspace; accepted intent remains available through the CLI.

For bulk imports, put a complete authored book under `.pstdio/extension-storage/pstdio.requirement-book/imports/`, run `book validate --path imports/<name>.json`, then `book import --path imports/<name>.json --workspace-id <id> --expected-digest <digest>`. Import checks the whole book and target revision, rejects surviving legacy requirement authorities, and preserves the accepted branch.

The initial project analysis and its limits remain in the saved PS-104 project-book report. No provider authentication, production performance qualification or full Cloud recovery acceptance is inferred from the population work.

Core chapters and rules use `RB` (for example, `RB1` and `RB 1.A.1`). Extension chapters and rules use `RBE` (for example, `RBE16` and `RBE 16.A.1`). Chapter numbers remain unchanged. Rule identities survive moves within their group; moving intent between Core and Extensions requires an explicit removal and addition with updated references. Former prototype extension references are retired.
