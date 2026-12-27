# Prompt Studio documentation

Prompt Studio is a workbench where people and agents build and use tools through extensions. Core owns shared execution, workspaces, state, sync, trust, and workbench contracts. Planner, Notes, and Reports own their domain workflows. Read the [mission](../guidance/0001-mission.md) before changing product boundaries.

The [design rules](../guidance/0002-design.md) guide interactions. The [nonfunctional requirements](../guidance/0003-nonfunctional-requirements.md) set mandatory resource and performance targets and describe nightly checks and local benchmark guidance.

## Guidance

- [Mission](../guidance/0001-mission.md)
- [Design rules](../guidance/0002-design.md)
- [Nonfunctional requirements](../guidance/0003-nonfunctional-requirements.md)
- [Pull requests and CI](../guidance/0004-ci.md)
- [Testing and validation](../guidance/0005-testing.md)
- [Engineering](../guidance/0006-engineering.md)
- [Contributing](../guidance/0007-contributing.md)
- [Planning and documentation](../guidance/0008-planning.md)
- [Troubleshooting](../guidance/0009-troubleshooting.md)

## Start here

- [Install Prompt Studio](getting-started/0001-install.md)
- [Set up repository development](development/0001-setup.md)
- [Run tests and validate changes](development/0002-testing.md)
- [Write a benchmark](development/0016-writing-benchmarks.md)
- [Understand CI stages: PRs, merge queue, main, nightly and stable releases](development/0015-ci-stages.md)
- [Build and smoke-test the relay](development/0006-relay.md)
- [Develop private account authority](development/0007-account-manager.md)
- [Device login development](development/0011-device-login.md)
- [Test the relay with two dashboards](development/0008-two-dashboard-relay.md)
- [Publish SDK and UI previews](development/0014-sdk-ui-previews.md)
- [Configure private service diagnostics](development/0010-service-diagnostics.md)
- [Write an extension](extensions/0001-authoring.md)
- [Look up SDK methods](../references/sdk/0003-api.md)
- [Check lessons when stuck](../lessons-learned)

## Storage and product boundaries

Runtime state normally lives under `PSTDIO_HOME` (default `~/.pstdio`), including the PGlite database, workspaces, installed user extensions, and logs. A linked folder keeps identity/configuration under `.pstdio`; extensions own their project content and draft layouts. This repository's documentation lives in `documentation/`. It is not a database snapshot or an automatic dashboard content source.

The API and dashboard share an authenticated runtime. Core sync uses SSE. There is no optional Electric SQL/Postgres synchronization mode described by these docs. See [API architecture](../references/architecture/0003-api.md) and [projects](../references/architecture/0015-projects.md).

## Organization and numbering

| Category | Purpose |
| --- | --- |
| `guidance` | Shared rules for mission, design, performance, testing, engineering, contributions, planning, CI, and troubleshooting |
| `guides` | Setup, development, testing, and task walkthroughs |
| `references` | API contracts, CLI commands, schemas, and architecture |
| `requirements` | PRDs (product requirements documents), with current or proposed status |
| `adrs` | Architecture decisions, including temporary limitations and removal criteria |
| `lessons-learned` | Diagnosed failures and rules that prevent recurrence |

Use topic folders within categories. References are grouped into `architecture/`, `cli/`, `extensions/`, `sdk/`, and `workbench/`. Guides group getting started, features, concepts, development, extension authoring, and SDK workflows. Requirements group API, CLI, dashboard, extension, and platform topics.

Every file has a four-digit number within its own folder: `NNNN-kebab-case.md`. For example, `references/architecture/0001-adapters-and-features.md` and `references/sdk/0001-overview.md` belong to separate sequences. Avoid repeating a folder's topic in the filename. Keep published numbers stable and add the next number in that folder. ADRs and lessons retain their existing folders and identifiers; do not recycle removed numbers. Keep ADR proposal dates when their status changes. Consolidate superseded ADRs and remove obsolete workarounds under the [ADR cleanup rules](../guidance/0008-planning.md#3-architecture-decisions). Package and extension READMEs, extension-owned product docs, and Canvas design guidance stay beside their owners.

Repository-wide guidance lives in `documentation/guidance/` and uses the same numbered filenames. The root `AGENTS.md` is an index: the mission comes first, followed by work guidance, including design and mandatory nonfunctional requirements. Reference rules by document, section, and numbered item, such as `001.1.1` (Mission → Purpose → rule 1); see [rule references](../guidance/0008-planning.md#5-rule-references).

Treat source-linked type declarations as the signature authority. Call requirements documents PRDs, not proposals. Mark unimplemented PRDs as proposed and delete superseded PRDs. Preserve the remaining numbers when a PRD is removed; gaps do not need to be filled.

## Publishing to prompt.studio/docs

The website publishes some folders as the Docs tab at [prompt.studio/docs](https://prompt.studio/docs/). It reads these files straight from the repository at build time:

- Guides: `guides/getting-started/`, `guides/features/`, `guides/concepts/`, `guides/extensions/`, and `guides/sdk/`
- References: `references/cli/`, `references/extensions/`, `references/sdk/`, and `references/workbench/`
- Extensions: `extensions/<name>/README.md` and the numbered files in `extensions/<name>/docs/` for Planner, Notes, Reports, Pages, the Claude Code, Codex, OpenCode, and Pi harnesses, and Extension Lab

Nothing else is published. This guide, `guides/development/`, `references/architecture/`, PRDs, ADRs, lessons learned, and `extensions/pstdio-planner/docs/superseded/` stay in the repository. The allow-list of published folders and their sidebar labels lives in `clients/landing-page/src/content/docs-topics.json`. A folder that is not on that list is never published, so a new folder stays private until someone adds it.

Published pages are written for users and extension authors who read them on the website without the repository open. Keep contributor material, such as repository test commands and Docker development stacks, in `guides/development/` or in an extension's `AGENTS.md`.

Every published page follows these rules. The website build fails when a page breaks them.

- No frontmatter.
- The first line is a `# Title` heading. It is the page's sidebar label, so keep it short.
- The first block after the title is a plain paragraph of one or two sentences, ideally under 160 characters. It becomes the page's description for search engines and link previews.
- The file number sets the page order in the sidebar. The URL drops it: `references/cli/0006-sessions.md` becomes `/docs/references/cli/sessions/`. An extension's `README.md` is its overview page.
- Use `##` headings for sections. They form the page outline.
- End each page with `*Updated at: YYYY-MM-DD*`, separated from the content by a blank line. Use the date of the latest content change and update it when editing the page. The website renders this line in italics.

Link with relative paths to `.md` files, so the same markdown works on GitHub and on the website. A link to a published page becomes a website link. A link to any other repository file, such as an ADR or a source file, becomes a link to that file on GitHub `main`. A relative link to a missing file fails the build. Anchors such as `0006-sessions.md#create-a-session` use GitHub-style heading slugs. Each heading on the website has a `#` link readers can open or copy. When linking to instructions within a page, include the section anchor, such as [CLI installation](getting-started/0001-install.md#install-only-the-command-line-tool).

## Links in public pages and skills

Public pages and bundled skills reach readers who do not have the repository. Follow these rules:

- Public pages and skills do not link to PRDs, `references/architecture/`, `guides/development/`, or lessons learned. These describe planned work or contributor setup, not what a released version supports. Link the public reference instead, or a source file for exact types.
- A public page may cite an ADR to explain a decision or a temporary limitation. The website shows it as a GitHub link. ADRs are never published.
- The website never publishes PRDs, ADRs, lessons learned, `guides/development/`, or `references/architecture/`, even if someone adds them to the allow-list.
- A skill is installed by copying its own folder. Relative links in a skill must stay inside that folder and reach files that Git tracks. Symbolic links are not copied, and every file must be UTF-8 text. Link central docs with `https://prompt.studio/docs/...` URLs; those must match a published page and heading.
- A link to this repository on GitHub `main` must reach an existing path.

## Documentation checks

These checks run in the `static_checks` job of Test and Build on every pull request, in the merge queue, and on `main`. They work offline and finish in a few seconds. They run on every change because renaming a source file can break a documentation link.

- `bun run --cwd scripts verify:docs-links` checks relative links and heading anchors in `documentation/`, every `README.md`, extension docs, and skills. It also checks unique ADR numbers, website docs URLs against the routes the website generates from the allow-list, GitHub links to `main`, the rules above, and exported skill folders.
- `bun run --cwd scripts verify:sdk-reference` checks that the SDK references name every public method group and method. It reads `PstdioClient` from `@pstdio/sdk/client` for `references/sdk/`, and the extension context, view context, and webview client from the source files that declare them ([context](../../packages/pst-api-contracts/src/extension-kernel/types/context.ts), [view context](../../packages/sdk/src/extensions/define-extension-view.ts), and [webview client](../../packages/sdk/src/extensions/webview-client.ts)) for `references/extensions/` and `references/sdk/`. Generated API reports are not checked in, so the check reads source. A name counts as documented when a code span or code block names it in the same section or table row as its group or type, or as `group.method`. Deprecated methods are skipped.

The weekly **Documentation links** workflow checks external URLs. It never runs on pull requests, so another site's outage cannot fail unrelated work. Failed URLs and the files that link to them appear in its job summary. Sites that refuse scripted requests (HTTP 401 or 403) are listed for a manual check but do not fail the run. Run it with `bun run --cwd scripts verify:docs-external-links`.

Documentation changes do not start application test suites. A Markdown change inside an extension runs that extension's own package checks, but not the published-extension or installed-CLI jobs. Changes to bundled skill assets other than Markdown, or to packaged runtime files, still need the package and packaged checks in the [testing guide](development/0002-testing.md).

## Ownership

Each canonical page has an owner. The owner reviews changes to it and keeps it true for the current release.

| Documentation | Owner |
| --- | --- |
| `guidance/` | Project maintainers |
| `guides/getting-started/`, `guides/features/`, `guides/concepts/`, `references/cli/` | CLI and runtime maintainers (`pstdio`) |
| `guides/extensions/`, `references/extensions/` | Extension platform maintainers (`pst-extensions`, `@pstdio/sdk/extensions`) |
| `guides/sdk/`, `references/sdk/` | SDK maintainers (`@pstdio/sdk`) |
| `references/workbench/` | Dashboard Workbench maintainers |
| `references/architecture/`, ADRs | Maintainers of the package each page describes |
| `guides/development/`, CI checks in `scripts/` | Developer tooling maintainers |
| PRDs | The owner named in each PRD |
| `extensions/<name>/README.md`, `docs/`, and `skills/` | That extension's maintainers |
| `create-pstdio-extension` skill | Extension platform and SDK maintainers |
| `pstdio` skill | CLI and runtime maintainers |
| This guide and the website allow-list (`docs-topics.json`) | Documentation and website maintainers |

When a public API changes, update these together in the same pull request:

1. The contract reference: the SDK, extension API, or CLI reference page.
2. The walkthrough or example that uses the API.
3. The skill that routes agents to it, including its links and offline essentials. See [maintaining skills](development/0009-maintaining-skills.md).

When an authoring contract changes, such as the manifest, a context API, or an extension CLI command, also run a fresh-agent trial with the packaged skill before the release. Use an agent with no earlier context, as described in [0013 · RBE 24.A.1](../requirement-book/book.json).

## Screenshots and GIFs

Prefer short GIFs when movement explains a feature: entering a sidebar level, choosing an option, dragging a row, or reloading a tool. Use a still screenshot when someone mainly needs to find a control or read a screen. Record real app interactions with sample data; do not animate a mock screen to imply working behavior.

For every new UX GIF, record matching light and dark variants of the same workflow. Use the same sample data, framing, actions, and playback speed. Save them with `-light.gif` and `-dark.gif` suffixes. Show the variant for the page’s active theme, and verify both versions remain animated after direct loading and in-site navigation.

Keep each recording focused on one workflow, with enough time to read the result. Avoid unnecessary typing and loading pauses. Store GIFs beside screenshots in `documentation/images/`, link them with relative Markdown paths, and give them useful alt text and a caption. Label the capture version when showing an earlier release. Verify the production asset still has multiple frames and plays after in-site navigation; image optimization must not flatten it.

Add screenshots when they help someone find a control, understand a screen, or check the result of a workflow. Getting-started guides and tool walkthroughs should show the relevant workbench or settings screen. API signatures and terminal-only instructions usually do not need an image.

Keep the source images in `documentation/images/` with descriptive kebab-case names. Use relative Markdown image paths so the same image works in the repository and on the website. Reuse an existing image when it shows the same screen; do not keep a second copy in the website's public folder.

For example, from a guide in `guides/getting-started/`:

```md
![Workbench showing the project sidebar and the Start page.](../../images/workbench.png)
```

Capture the real app with `bun run dev:playwright`, using its printed dashboard URL. Use a disposable project and sample content. Capture both light and dark themes for UX GIFs; choose the clearest theme for still screenshots. Do not include credentials, private paths, or personal conversations. Stop the capture stack afterward with `bun run dev:playwright:down`.

Show enough of the workbench to explain where a tool lives. For settings, capture the dialog with its navigation and relevant controls, rather than the whole desktop. Keep text readable at the documentation's column width. Give every image useful alt text and a nearby sentence that explains what to look for. State when enabled extensions or sample data make the picture differ from a new project.

Update screenshots when the visible workflow changes. Build the website and check the images on desktop and mobile before publishing. The production image must include them; a source-folder mount must not be needed to serve documentation screenshots.

## Blog posts

Blog posts live in `clients/landing-page/src/content/blog/`. Their frontmatter has `title`, `description`, `published`, `category`, and an author ID from `src/content/blog-authors.ts`. Use `author: aurelien-franky` for Aurélien Franky. The author registry supplies the name and local avatar. Reading time is calculated from article text at 220 words per minute; do not store it in frontmatter.

Release article views show an alpha notice before the body: Prompt Studio is still in alpha. Its APIs and core feature set are not fully defined yet and can change day by day, introducing breaking changes until beta. Keep the shared notice in `PostView` consistent when the release stage changes.

Give each post one category: `release` for shipped versions and their changes, `thoughts` for ideas and personal essays, or `tool showcase` for a specific tool and how people and agents use it. The schema rejects missing or unknown categories. The list and article header show the category, and article metadata carries it as `articleSection`.

Every post has its own paired light and dark banners. Generate a distinct 4:1 piece with the repo-local Shape Art extension: `pst shape-art piece generate --id blog-<post-slug> --background ink --width 1600 --height 400`. Follow the [Shape Art skill](../../.pstdio/extensions/shape-art/skills/shape-art/SKILL.md). Allow all six shape kinds, including yellow commands and orange automation shapes. Save a second recipe with the same seed and composition on a paper background, using an `-light` suffix. Pieces in `design/art/` are ignored drafts. Copy each PNG and its editable JSON recipe together into the blog's `images/` folder before using them in a new post. Existing tracked banners can keep their current paths.

```yaml
image:
  light: ./images/blog-my-post-light.png
  dark: ./images/blog-my-post.png
```

Astro checks both source paths and optimizes the banners. The site shows the variant for its active theme; link previews use the light variant. Keep the original proportions and opaque backgrounds. Art is decorative; screenshots and GIFs in the body explain the actual product.

The blog list highlights the newest post with a wide banner and larger title. Older entries have no artwork in the list. Every card includes the author avatar/name, date, reading time, category, and description, and its whole area opens the post. Cards zoom slightly on hover and show a keyboard focus ring; reduced motion disables the zoom. Article pages keep their full banners. Use `##` headings for article sections: posts with at least two sections show the shared **On this page** outline on wide screens, with links to headings and a marker for the section being read.

Write `published` as an unquoted date or UTC timestamp. Use a release's actual publication timestamp for release posts, so posts about releases published on the same day sort correctly. Check published GitHub releases; exclude drafts. Link each release post to its release notes and relevant changelogs at that release tag. Describe selected changes in terms of what people can do, and distinguish platform features from extension workflows.

Keep an original post's publication date when adding images or correcting it. Reuse relevant documentation screenshots. Label a recent capture when it illustrates an older release, and do not imply that a pictured control was introduced in that release unless the changelog confirms it.

Follow the [write-blog-post skill](../../.pstdio/extensions/pstdio-dev/skills/write-blog-post/SKILL.md) for post structure, charts, recordings, code examples and publication checks. Markdown GIFs and SVGs named `-light` and `-dark` use the page's active theme. Include both with matching alt text and one caption; the website hides the inactive variant.

## Guides

### Getting started

- [0001 — Install Prompt Studio](getting-started/0001-install.md)
- [0002 — Open a project](getting-started/0002-open-a-project.md)
- [0003 — Add tools](getting-started/0003-add-tools.md)
- [0004 — Run agents](getting-started/0004-run-agents.md)
- [0005 — Troubleshooting](getting-started/0005-troubleshooting.md)

### Features

- [0001 — Pages](features/0001-pages.md)
- [0002 — Editors](features/0002-editors.md)
- [0003 — Commands](features/0003-commands.md)
- [0004 — Skills](features/0004-skills.md)
- [0005 — Hooks](features/0005-hooks.md)
- [0006 — Schedules](features/0006-schedules.md)
- [0007 — Agents](features/0007-agents.md)
- [0008 — Command line](features/0008-command-line.md)
- [0009 — Workspaces](features/0009-workspaces.md)
- [0010 — Search](features/0010-search.md)
- [0012 — Navigation](features/0012-navigation.md)
- [0013 — Links between tools](features/0013-links.md)
- [0014 — Privacy and safety](features/0014-privacy-and-safety.md)
- [0015 — Extension management](features/0015-extension-management.md)
- [0016 — Keyboard shortcuts](features/0016-keyboard-shortcuts.md)
- [0017 — Settings](features/0017-settings.md)
- [0018 — Themes](features/0018-themes.md)

### How Prompt Studio works

- [0001 — Projects and workspaces](concepts/0001-projects-and-workspaces.md)
- [0002 — Extensions](concepts/0002-extensions.md)
- [0003 — Agents and harnesses](concepts/0003-agents.md)
- [0004 — Local and remote work](concepts/0004-local-and-remote.md)

### Developer tools

- [0003 — Developer tools](0003-developer-tools.md)

### Development

- [0001 — Development setup](development/0001-setup.md)
- [0002 — Tests](development/0002-testing.md)
- [0003 — Canvas coverage](development/0003-canvas-coverage.md)
- [0004 — Pull request area labels](development/0004-pull-request-labels.md)
- [0005 — Extension conformance and regression coverage](development/0005-conformance.md)
- [0006 — Relay development](development/0006-relay.md)
- [0007 — Account authority development](development/0007-account-manager.md)
- [0007 — Extra theme comparison](development/0007-extra-theme-comparison.md)
- [0008 — Test the relay with two dashboards](development/0008-two-dashboard-relay.md)
- [0009 — Maintaining skills](development/0009-maintaining-skills.md)
- [0010 — Service diagnostics](development/0010-service-diagnostics.md)
- [0011 — Device login development](development/0011-device-login.md)
- [0012 — Portable relay and account manager deployment](development/0012-portable-cloud-deployment.md)
- [0013 — Independent core extension releases](development/0013-independent-extension-releases.md)
- [0014 — Publish SDK and UI previews](development/0014-sdk-ui-previews.md)
- [0015 — CI stages](development/0015-ci-stages.md)
- [0016 — Frozen critical workload benchmarks](development/0016-writing-benchmarks.md)
- [0017 — Cloud phase 1 acceptance](development/0017-cloud-acceptance.md)
- [0019 — Upgrade ordered records and logs](development/0019-ordered-storage-upgrade.md)
- [0020 — Personal history's device-log projection](development/0020-personal-history-projection.md)
- [0021 — CLI command groups](development/0021-cli-command-groups.md)
- [0022 — Relay monitoring](development/0022-relay-monitoring.md)
- [0023 — Qualify a Microsoft team on Cloud](development/0023-microsoft-team-cloud-acceptance.md)
- [0024 — Two Cloud Workspaces team harness](development/0024-cloud-team-harness.md)
- [0024 — Docker test workspaces](development/0024-cloud-test-workspaces.md)
- [0025 — Give a preview a welcome tour](development/0025-preview-tours.md)

### Build extensions

- [0001 — Write an extension](extensions/0001-authoring.md)
- [0002 — Workbench cookbook](extensions/0002-workbench-cookbook.md)
- [0003 — Automation cookbook](extensions/0003-automation.md)
- [0004 — Move to remote execution](extensions/0004-remote-execution-migration.md)
- [0006 — Smoke checks](extensions/0006-smoke-checks.md)
- [0007 — Make actions CLI-ready](extensions/0007-cli-ready-actions.md)
- [0008 — Extension file storage](extensions/0008-extension-storage.md)
- [0009 — Allocated extension files](extensions/0009-allocated-extension-files.md)
- [0010 — Share state and retain project data](extensions/0010-shared-state-and-project-lifetimes.md)
- [0011 — First-party extension identity upgrades](extensions/0011-identity-upgrades.md)
- [0012 — Numeric property editing](extensions/0012-numeric-property-editing.md)
- [0013 — Compose a view](extensions/0013-compose-a-view.md)

### Use the SDK

- [0001 — Client](sdk/0001-client.md)
- [0002 — Immutable assets](sdk/0002-assets.md)
- [0003 — Save related records](sdk/0003-storage.md)
- [0004 — Log in and sync cloud projects](sdk/0004-device-login.md)

## References

### Architecture

- [0001 — Adapters and Features](../references/architecture/0001-adapters-and-features.md)
- [0002 — Agents and extension harnesses](../references/architecture/0002-agents.md)
- [0003 — API](../references/architecture/0003-api.md)
- [0004 — Compiled CLI distribution](../references/architecture/0004-bun-compiled-distribution.md)
- [0005 — Control and execution planes](../references/architecture/0005-control-and-execution-planes.md)
- [0006 — Desktop application foundation](../references/architecture/0006-desktop.md)
- [0007 — Extension navigation](../references/architecture/0007-extension-navigation.md)
- [0008 — Extension resource identities](../references/architecture/0008-extension-resource-identities.md)
- [0009 — Extension workbench composition](../references/architecture/0009-extension-workbench-composition.md)
- [0010 — Extension runtime](../references/architecture/0010-extensions-runtime.md)
- [0011 — Extension Runtime Boundaries](../references/architecture/0011-hooks-runtime-boundaries.md)
- [0012 — Local and remote workspaces](../references/architecture/0012-local-and-remote.md)
- [0013 — Package Boundaries](../references/architecture/0013-package-boundaries.md)
- [0014 — Project extension runtime snapshots](../references/architecture/0014-project-extension-runtime-snapshots.md)
- [0015 — Projects and workspaces](../references/architecture/0015-projects.md)
- [0016 — Remote execution and automation](../references/architecture/0016-remote-execution-and-automation.md)
- [0017 — Service Layer](../references/architecture/0017-service-layer.md)
- [0018 — Session Queue](../references/architecture/0018-session-queue.md)
- [0019 — Session Status Lifecycle](../references/architecture/0019-session-status-lifecycle.md)
- [0020 — Sessions](../references/architecture/0020-sessions.md)
- [0021 — Streaming](../references/architecture/0021-stream.md)
- [0022 — Workspace Diff Presentation](../references/architecture/0022-workspace-diff-presentation.md)
- [0023 — Worktrees and Git operations](../references/architecture/0023-worktrees.md)
- [0024 — Extension API version checks](../references/architecture/0024-extension-api-version-checks.md)
- [0024 — Resource anchors](../references/architecture/0024-resource-anchors.md)
- [0025 — Database upgrades](../references/architecture/0025-database-upgrades.md)
- [0026 — Local CRDT storage](../references/architecture/0026-synchronization-contracts.md)
- [0028 — Link icons](../references/architecture/0028-link-icons.md)
- [0029 — Blind relay](../references/architecture/0029-blind-relay.md)
- [0030 — Live channel](../references/architecture/0030-live-channel.md)
- [0031 — What belongs in the database](../references/architecture/0031-database-contents.md)
- [0031 — State owner dispositions](../references/architecture/0031-state-owner-dispositions.md)
- [0032 — API 0.3 removal inventory](../references/architecture/0032-api-0-3-removal-inventory.md)
- [0033 — Extension API simplification release plan](../references/architecture/0033-simplification-release-plan.md)
- [0034 — Extension API shape alignment acceptance](../references/architecture/0034-shape-alignment-acceptance.md)
- [0035 — Extension storage acceptance](../references/architecture/0035-storage-acceptance.md)
- [0036 — API clarity prototype](../references/architecture/0036-api-clarity-prototype.md)

### CLI

- [0001 — Overview](../references/cli/0001-overview.md)
- [0002 — Agents](../references/cli/0002-agents.md)
- [0003 — Runtime commands](../references/cli/0003-setup.md)
- [0004 — Projects](../references/cli/0004-projects.md)
- [0005 — Workspaces](../references/cli/0005-workspaces.md)
- [0006 — Sessions](../references/cli/0006-sessions.md)
- [0009 — Board views](../references/cli/0009-board-views.md)
- [0010 — Scheduled automations](../references/cli/0010-scheduled-automations.md)
- [0011 — Extensions](../references/cli/0011-extensions.md)
- [0012 — Resource Activity](../references/cli/0012-resource-activity.md)

### Extension API

- [0001 — Overview](../references/extensions/0001-api.md)
- [0002 — Manifest and installation](../references/extensions/0002-manifest-and-installation.md)
- [0003 — Commands](../references/extensions/0003-command-and-process-api.md)
- [0004 — Contributions](../references/extensions/0004-contribution-api.md)
- [0005 — Webviews and storage](../references/extensions/0005-webview-and-storage-api.md)
- [0006 — Lifecycle automation](../references/extensions/0006-lifecycle-automation.md)
- [0007 — Durable work](../references/extensions/0007-durable-automation.md)
- [0008 — Workbench composition](../references/extensions/0008-contextual-workbench-composition.md)
- [0009 — Modes and layout](../references/extensions/0009-modes-and-layout.md)
- [0010 — Navigation and layout state](../references/extensions/0010-navigation-and-layout-state.md)
- [0012 — Renderer edit and refresh](../references/extensions/0012-renderer-edit-refresh-lifecycle.md)
- [0014 — API versioning](../references/extensions/0014-api-versioning.md)
- [0015 — Harness commands and chat modes](../references/extensions/0015-harness-commands.md)
- [0016 — First-party native harness commands](../references/extensions/0016-native-harnesses.md)
- [0016 — Workflow status migration](../references/extensions/0016-workflow-status-migration.md)
- [0017 — Saved collection views](../references/extensions/0017-saved-collection-views.md)
- [0018 — Data migrations](../references/extensions/0018-data-migrations.md)
- [0019 — Extension API 0.2.0 migration](../references/extensions/0019-api-0-2-migration.md)
- [0019 — Related resource openings](../references/extensions/0019-related-resource-openings.md)
- [0021 — Artifact mounts and storage](../references/extensions/0021-artifact-mounts-and-storage.md)
- [0022 — Terminal sessions](../references/extensions/0022-terminal-sessions.md)
- [0023 — Client and HTTP conventions](../references/extensions/0023-client-conventions.md)
- [0027 — Device performance diagnostics](../references/extensions/0027-performance-diagnostics.md)
- [0028 — Native chat views](../references/extensions/0028-native-chat.md)
- [0029 — Editor selection actions](../references/extensions/0029-editor-selection-actions.md)
- [0030 — Invocation authority](../references/extensions/0030-invocation-authority.md)
- [0031 — Private project data and conversion](../references/extensions/0031-private-project-data.md)
- [0032 — Processes](../references/extensions/0032-processes.md)
- [0033 — Connections](../references/extensions/0033-connections.md)
- [0034 — Files, workspaces, and account](../references/extensions/0034-context-services.md)
- [0035 — Agent sessions](../references/extensions/0035-sessions.md)
- [0036 — Composed views](../references/extensions/0036-composed-views.md)
- [0037 — Tables and boards](../references/extensions/0037-tables-and-boards.md)
- [0038 — Sidenav, status bar, and action bars](../references/extensions/0038-navigation-and-bars.md)
- [0039 — Project setup and dashboard commands](../references/extensions/0039-project-setup.md)

### SDK

- [0001 — Overview](../references/sdk/0001-overview.md)
- [0002 — Resource types](../references/sdk/0002-resources.md)
- [0003 — Method reference](../references/sdk/0003-api.md)
- [0004 — Grouped storage](../references/sdk/0004-storage.md)
- [0006 — Append-only logs](../references/sdk/0006-append-only-logs.md)
- [0007 — Project composition](../references/sdk/0007-project-composition.md)

### Workbench

- [0001 — Overview](../references/workbench/0001-overview.md)
- [0002 — API](../references/workbench/0002-api.md)
- [0003 — Contribution ownership](../references/workbench/0003-contribution-ownership.md)
- [0004 — Navigation](../references/workbench/0004-navigation.md)
- [0005 — Webview hosts](../references/workbench/0005-webview-hosts.md)
- [0006 — Keyboard shortcuts](../references/workbench/0006-keyboard.md)
- [0007 — Extension shortcuts](../references/workbench/0007-extension-shortcuts.md)
- [0008 — Multiple workbenches in one window](../references/workbench/0008-multiple-workbenches.md)

## Product requirements

Use the [canonical Requirement book](../requirement-book/book.json), its [usage guide](../requirement-book/README.md), and [migration ledger](../requirement-book/migration.md). Product intent is edited once in the book; guides explain workflows and references explain APIs. Proposed entries do not establish implementation or release availability.

## ADRs

- [0001 — ADR: Unified Test Runner — bun test](../adrs/0001-unified-bun-test.md)
- [0003 — Test agent sessions through the real lifecycle](../adrs/0003-replace-dry-run-with-fake-agent.md)
- [0004 — ADR: Test Environment Isolation via Bun Preload](../adrs/0004-test-env-isolation.md)
- [0005 — ADR: Run the Backend Dev Server Without `bun --watch`](../adrs/0005-no-watch-backend-dev-server.md)
- [0007 — ADR: Temporary Direct Terminal WebSocket Endpoint](../adrs/0007-temporary-direct-terminal-websocket-endpoint.md)
- [0008 — ADR: Capability-Secured Extension Webview Assets](../adrs/0008-capability-secured-extension-webview-assets.md)
- [0009 — ADR: Temporary Non-Blocking Bun Shutdown](../adrs/0009-temporary-non-blocking-bun-shutdown.md)
- [0012 — ADR 0012: Temporary webview client type source](../adrs/0012-temporary-webview-client-type-source.md)
- [0013 — ADR: Temporary Windows Desktop Release Deferral](../adrs/0013-temporary-windows-desktop-release-deferral.md)
- [0014 — ADR 0014: Extension catalog as data](../adrs/0014-extension-catalog-as-data.md)
- [0015 — Template content belongs to extensions — Temporary legacy migration](../adrs/0015-template-content-belongs-to-extensions-temporary-migration.md)
- [0016 — ADR 0016: keep the grouped collection renderer in core](../adrs/0016-collection-renderer-stays-in-core.md)
- [0017 — Temporary local dependency install context](../adrs/0017-temporary-local-dependency-install-context.md)
- [0018 — Temporary API test process isolation](../adrs/0018-temporary-api-test-process-isolation.md)
- [0019 — Temporary space-free Linux desktop package paths](../adrs/0019-temporary-linux-desktop-package-paths.md)
- [0020 — Temporary packaged debugger attachment order](../adrs/0020-temporary-packaged-debugger-attachment-order.md)
- [0021 — Temporary native title bar updates after the first show](../adrs/0021-temporary-title-bar-updates-after-first-show.md)
- [0023 — Temporary keyboard drag activation barrier](../adrs/0023-temporary-keyboard-drag-activation-barrier.md)
- [0024 — Temporary Git subprocess pipe ownership](../adrs/0024-temporary-git-subprocess-pipe-ownership.md)
- [0025 — Temporary registry source for Electron node-gyp](../adrs/0025-temporary-electron-node-gyp-registry-source.md)
- [0026 — Temporary Bun bootstrap for browser CI containers](../adrs/0026-temporary-container-bun-bootstrap.md)
- [0028 — Temporary native build tool selection](../adrs/0028-temporary-native-build-tool-selection.md)
- [0029 — Temporary Chromium-only Playwright bundle](../adrs/0029-temporary-chromium-only-playwright-bundle.md)
- [0032 — Temporary macOS desktop CI indexing isolation](../adrs/0032-temporary-macos-ci-indexing.md)
- [0033 — Temporary terminal foreground probe](../adrs/0033-temporary-terminal-foreground-probe.md)
- [0034 — Temporary file-backed extension connection secrets](../adrs/0034-temporary-file-connection-secret-store.md)
- [0035 — Temporary reconciliation for file-backed connection secrets](../adrs/0035-temporary-file-secret-reconciliation.md)
- [0036 — Temporary Windows install scenario isolation](../adrs/0036-temporary-windows-install-scenario-isolation.md)
- [0037 — Temporary startup window display at DOM readiness](../adrs/0037-temporary-startup-show-after-document-load.md)
- [0038 — Temporary landing page Bun runtime pin](../adrs/0038-temporary-landing-page-bun-runtime-pin.md)
- [0039 — Temporary Node Windows directory removal](../adrs/0039-temporary-node-windows-directory-removal.md)
- [0040 — Temporary export marker for bundled type files](../adrs/0040-temporary-dts-export-marker.md)
- [0041 — Temporary Windows extension dependency links](../adrs/0041-temporary-windows-extension-dependency-links.md)
- [0043 — Temporary CI Docker Hub mirror](../adrs/0043-temporary-ci-docker-hub-mirror.md)
- [0044 — Temporary CI limits for heavy-setup tests](../adrs/0044-temporary-ci-limits-for-heavy-setup-tests.md)
- [0046 — Let extension webviews write to the clipboard when they declare it](../adrs/0046-declared-webview-clipboard-writes.md)
- [0047 — Semantic versioning for the extension API](../adrs/0047-semantic-versioning-for-the-extension-api.md)
- [0048 — Motion Lab runtime studies](../adrs/0048-motion-lab-runtime-studies.md)
- [0049 — Temporary scroll content width override for panel tabs](../adrs/0049-temporary-scroll-content-width-override.md)
- [0050 — Reuse webview bundles across restarts](../adrs/0050-reuse-webview-bundles-across-restarts.md)
- [0052 — Temporary Codex question delivery confirmation](../adrs/0052-temporary-codex-question-delivery-confirmation.md)
- [0053 — Temporary webview move fallback](../adrs/0053-temporary-webview-move-fallback.md)
- [0055 — Temporary webview guest message filter](../adrs/0055-temporary-webview-guest-message-filter.md)
- [0056 — Temporary KaTeX security override](../adrs/0056-temporary-katex-security-override.md)
- [0057 — Browser sessions in per-origin storage](../adrs/0057-browser-sessions-in-per-origin-storage.md)
- [0060 — Board views are core project data](../adrs/0060-shared-project-board-views.md)
- [0061 — Project resource anchors](../adrs/0061-project-resource-anchors.md)
- [0062 — Temporary Codex history identity migration](../adrs/0062-temporary-codex-history-identity-migration.md)
- [0063 — Temporary Claude literal slash input](../adrs/0063-temporary-claude-literal-slash-input.md)
- [0064 — Codex App Server runtime](../adrs/0064-codex-app-server-runtime.md)
- [0065 — Stream command results over the shared client stream](../adrs/0065-stream-command-results-over-the-shared-client-stream.md)
- [0067 — Separate performance budgets from execution allowances](../adrs/0067-separate-performance-budgets-from-execution-allowances.md)
- [0072 — Publish releases from one verified commit](../adrs/0072-gate-merges-on-builds-and-publish-releases-all-or-nothing.md)
- [0077 — Extension-owned data migrations](../adrs/0077-extension-owned-data-migrations.md)
- [0083 — Temporary runtime Planner write guards](../adrs/0083-temporary-runtime-planner-write-guards.md)
- [0088 — Temporary tooltip hover reset](../adrs/0088-temporary-tooltip-hover-reset.md)
- [0099 — Durable record query projections](../adrs/0099-durable-record-query-projections.md)
- [0100 — One document per resource](../adrs/0100-one-document-per-resource.md)
- [0101 — Temporary flaky test quarantine](../adrs/0101-temporary-flaky-test-quarantine.md)
- [0103 — A database baseline replaces in-place upgrades](../adrs/0103-database-baseline-replaces-in-place-upgrades.md)
- [0106 — Deliver core extension releases independently through PSX](../adrs/0106-independent-core-extension-delivery.md)
- [0107 — Publish SDK and UI previews without a host release](../adrs/0107-independent-sdk-ui-previews.md)
- [0124 — Separate account authority from content](../adrs/0124-separate-account-authority-from-content.md)
- [0129 — Prioritize merge checks and certify release candidates](../adrs/0129-prioritize-merge-checks-and-certify-release-candidates.md)

## Lessons learned

Lessons cover failures that can recur in current development. Follow the [maintenance rules](../guidance/0008-planning.md#6-lessons-learned).

| Lesson | When to use |
| --- | --- |
| [0001 — Check runtime support before using browser APIs](../lessons-learned/0001-no-bun-eventsource.md) | Shared browser and CLI code. |
| [0002 — Protect database ownership and clean shutdown](../lessons-learned/0002-pglite-wal-corruption.md) | Database ownership, restarts, or inspection. |
| [0005 — Use summaries in list views](../lessons-learned/0005-diff-cpu-spike-on-kanban.md) | Lists and aggregate data. |
| [0006 — Keep status changes and their side effects together](../lessons-learned/0006-session-status-hooks-missing-on-secondary-paths.md) | Session transitions, queues, or hooks. |
| [0007 — Respect streaming CLI input and completion boundaries](../lessons-learned/0007-claude-code-follow-up-resume-requires-eof.md) | Harness input, steering, or completion. |
| [0008 — Load history before applying follow-up patches](../lessons-learned/0008-follow-up-message-ordering-in-claude-code-sessions.md) | Conversation resume, snapshots, or reconnects. |
| [0009 — Background work can keep a green test process alive](../lessons-learned/0009-execfilesync-blocks-bun-test-exit.md) | Schedulers, timers, or test-process hangs. |
| [0010 — Separate model selection, session memory, and provider payloads](../lessons-learned/0010-session-model-selection-contract-regressions.md) | Agent and model selection. |
| [0012 — Bound watcher registration on each platform](../lessons-learned/0012-linux-recursive-fs-watch-crawls-node-modules.md) | File watchers and extension reloads. |
| [0014 — Await cleanup and drain work before closing resources](../lessons-learned/0014-fatal-exit-skips-async-cleanup.md) | Startup, shutdown, or background callbacks. |
| [0015 — Anchor context menus in their viewport](../lessons-learned/0015-anchor-context-menus-in-their-viewport.md) | Context menus in scrolled or embedded views. |
| [0016 — Await I/O before using Bun promise assertions](../lessons-learned/0016-bun-expect-rejects-blocks-pipe-reads.md) | Bun tests that await process or socket I/O. |
| [0017 — Distinguish an exited process from an existing PID](../lessons-learned/0017-unreaped-processes-look-alive.md) | Detached processes and Linux containers. |
| [0018 — Exercise realistic data sizes before rewriting storage](../lessons-learned/0018-in-place-upgrades-meet-real-data-last.md) | Storage formats, imports, or bulk writes. |
