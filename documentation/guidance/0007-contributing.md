# Contributing

Before changing any file, follow [Starting work](#7-starting-work): every change needs a ticket and a workspace. That section lists the exceptions.

## 1. Git

1. Name branches `<category>/<kebab-description>`, using `feature`, `bugfix`, `hotfix`, `test`, or `chore`. Example: `feature/add-new-event-button`.
2. Use commit messages `<category>(<PS-XXX>): <statement>; <statement>`, with `feat`, `fix`, `refactor`, or `chore`. Write each statement as an imperative phrase that completes “This commit will …”; omit that prefix from the message. Example: `fix(PS-42): add new button component; add new button to templates`.
3. Open PRs as drafts against `main` unless the user says otherwise.
4. Use PR titles `<category>(<PS-XXX>): <statement>`, such as `fix(PS-42): add new button component`.
5. Use the headings in the [PR template](../../.github/pull_request_template.md), in the same order. `gh pr create --body` replaces the template, so include the headings yourself.
6. Follow [PR and CI completion](0004-ci.md) through the latest commit.
7. Agents must create worktrees through Prompt Studio workspaces, using `pst workspaces create` or **Create workspace**. Do not run `git worktree add` directly.

## 2. Generated files

1. Never commit generated files except the approved exceptions in section 3. Generated files include build output, bundles, compiled previews, reports, snapshots, caches, and type stubs recreated by a command. Commit the source and command instead.
2. Before every commit, run `git status` and `git diff --cached --stat`.
3. Unstage generated files that are not exceptions. Remove them from the branch if already committed.
4. If a check fails because a generated file is missing or stale, report it instead of committing the file.
5. Adding an exception requires explicit user approval in the same conversation and an update to section 3.
6. Never commit the UI Canvas preview catalog. Canvas and CI build it from source. Content hashes can cascade through shared imports, changing hundreds of generated files and hiding the source change in review.

## 3. Generated-file exceptions

1. Commit `bun.lock` and `extensions/*/bun.lock` only when dependencies change. Sync extension lockfiles with `bun run --cwd scripts release:extension-lockfiles:sync`.
2. Commit migrations under `packages/pst-db/drizzle/**`, `services/account-manager/drizzle/**`, `services/relay/drizzle/**`, and `services/psx/drizzle/**` only for schema changes. Generate them with the package's `db:generate` script; follow section 6. PS-1476's approved Phase 3 relocation also retains the already tracked PostgreSQL upgrade inputs under `packages/pstdio-legacy-import/drizzle/**` and `packages/pstdio-legacy-import/drizzle-0.46/**`, including their metadata. This permits moving the existing inputs unchanged; it does not permit hand-authored migration SQL or new generated legacy baselines.
3. Only the Changesets release process writes committed `CHANGELOG.md` files and `package.json` versions. Feature PRs add `.changeset/*.md` files.
4. Commit `packages/pst-extensions/src/bridge/webview-runtime/runtime.bundle.js` whenever rebuilding it changes it: its source in `packages/pst-extensions/src/bridge` changed, or a dependency it bundles changed, such as the public SDK. Rebuild it with `bun run --cwd packages/pst-extensions build:runtime`; never edit it by hand.
5. Commit `extensions/harness-codex/src/protocol/**` only when the supported Codex app-server protocol changes. Copy these types from Codex's ts-rs output; do not edit them by hand.
6. For the Prompt Studio 0.46 and UI Canvas posts, commit final PNG banners and JSON recipes under `clients/landing-page/src/content/blog/images/blog-prompt-studio-0-46*` and `blog-ui-canvas*`, plus GIF workflows and SVG screenshots under `documentation/images/prompt-studio-0-46-*` and `ui-canvas-*`. Raw captures, preview catalogs, and site build output remain excluded.

7. For the Prompt Studio 0.48 post, commit final PNG banners and JSON recipes under `clients/landing-page/src/content/blog/images/blog-prompt-studio-0-48*`, plus GIF workflows and SVG screenshots under `documentation/images/prompt-studio-0-48-*`. Keep raw captures and site build output excluded.

8. For the Prompt Studio 0.49 post, commit final PNG banners and JSON recipes under `clients/landing-page/src/content/blog/images/blog-prompt-studio-0-49*`, plus workflow GIFs and the performance chart and its recipe under `documentation/images/prompt-studio-0-49-*`. Keep raw captures and site build output excluded.
9. For the Home idea carousel, commit the requested light and dark screenshots under `clients/landing-page/public/images/home-ideas/`. Keep capture builds and raw image-generation outputs excluded.
10. For the Prompt Studio 0.51 post, commit the PNG banners and JSON recipes under `clients/landing-page/src/content/blog/images/blog-prompt-studio-0-51*` and the table GIFs and window and chat screenshots under `documentation/images/prompt-studio-0-51-*`. Keep raw captures and site build output excluded.
11. For the Prompt Studio 0.52 post, commit the PNG banners and JSON recipes under `clients/landing-page/src/content/blog/images/blog-prompt-studio-0-52*` and the Slack thread GIFs and the Supervisor diagram under `documentation/images/prompt-studio-0-52-*`. Keep raw captures, capture scripts and site build output excluded.

## 4. Large changes

1. Work may start without size approval. PRs adding 8,000 or more lines require human review before merge under [004.1.14](0004-ci.md#1-finishing-a-pull-request).
2. Count every added line, including lockfiles, translations, tests, copied code, generated output, and fixtures. Check size with `git diff --shortstat origin/main...HEAD`. GitHub's PR additions determine the `large-change` label.

## 5. Changesets

1. Apply these rules to changes compared with `main`, not changes made earlier on the same branch.
2. Changesets cover `pstdio`, `@pstdio/sdk`, `@pstdio/ui`, `@pstdio/canvas`, and every core extension.
3. For other changes under `packages/`, including dashboard Workbench changes, add a changeset for `pstdio` only.
4. For SDK, UI, or Canvas package changes, include both `pstdio` and the changed package.
5. For extension source or asset changes, include that extension. Extension-only changesets must not bump the host or other extensions.
6. Add new private packages under `packages/` or `clients/` to `.changeset/config.json`'s `ignore` list.
7. Run `bun changeset`, select `patch`, `minor`, or `major`, and write a one-line changelog summary.
8. Never edit versions in `package.json` by hand.
9. Do not add changesets for changes that only affect tests or code structure.
10. `pstdio`, `@pstdio/sdk`, `@pstdio/ui`, `@pstdio/desktop`, and `@pstdio/canvas` share a fixed version group. Core extensions have independent versions and changelogs.
11. Extension PRs own their SDK and UI dependency ranges. See [independent extension releases](../guides/development/0013-independent-extension-releases.md).

## 6. Database migrations

1. Never create or edit Drizzle migration SQL by hand.
2. Change the schema source first, then generate the migration with the package script, such as `bun run --cwd packages/pst-db db:generate`.
3. If a generated migration is wrong, fix the schema or generation setup and generate it again.
4. A PR may contain only one migration entry. If the tools create more than one, combine them into one without editing generated SQL by hand.

## 7. Starting work

1. Track every change in a Planner ticket. Before the first edit, find the ticket or create one with the `create-ticket` skill. This includes quick fixes, documentation and changes requested in chat.
2. Make every change in a Prompt Studio workspace linked to its ticket, not in the project's default workspace. If your session already runs in this ticket's workspace, use it. Otherwise run `pst pstdio.planner ticket-workspaces --id PS-XXX` and reuse the ticket's existing workspace. If there is none, create one and work at the path it prints:

   ```bash
   pst workspaces create --provider pstdio.worktree --params '{"base":"origin/main"}'
   pst pstdio.planner link --id PS-XXX --workspace WS-XXX
   ```

3. Keep the main checkout, the project's default workspace, clean and on `main`. Read there, and fast-forward `main` when it has no changes. Do not edit files or commit there. Do not switch branches there, except back to `main` when there are no uncommitted changes and no other session is using the checkout.
4. If a session starts in the main checkout, move to a workspace before the first edit. If you find uncommitted changes there that are not yours, leave them and tell the user.
5. Prompt Studio commands may write their own files to the main checkout, such as ticket files, reports and Shape Art output. You may edit those files there when the command's workflow requires it, such as filling in a ticket before `save-ticket`. Move any output you want to commit into your workspace.
6. Reading, answering questions and reviewing need no ticket or workspace. Automated release and dependency PRs need neither.
7. Only an explicit user instruction for that change can waive these rules. Record the waiver in the PR, or in the ticket when there is no PR. If `pst` is unavailable, ask the user before editing.
