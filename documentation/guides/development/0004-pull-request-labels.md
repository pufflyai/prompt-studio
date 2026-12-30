# Pull request labels

The `PR area labels` workflow marks changes that need focused review. Nine amber labels identify areas. Two additional labels flag required human review. A PR without an area label can still need careful review.

| Automatic label | Review focus |
| --- | --- |
| `extensions` | Extension behavior and use of public SDK contracts |
| `sdk` | Public SDK and API contracts, types, and consumer compatibility |
| `database` | Schemas, migrations, data integrity, and file storage |
| `extension-runtime` | Extension installation, lifecycle, bridges, and processes |
| `security` | Runtime authentication, secrets, webview access, and desktop isolation |
| `sync` | Event delivery, ordering, reconnects, and consistency |
| `release` | Packaging, publishing, and the release and production validation workflows |
| `ci` | CI workflows and permissions, test selection, and label policy |
| `dashboard-ui` | Core UI and dashboard chrome: compare with the live Canvas design and [design rules](../../guidance/0002-design.md) |

`.github/labeler.yml` is the executable mapping source. Whole-package rules include tests and documentation. `dashboard-ui` is the exception: it covers the sources of the dashboard, the workbench and `@pstdio/ui`, the dashboard's `index.html` and `public/` assets, the icon font and the design system file, but not test files or test fixtures, support, utilities and helpers. Stories, story fixtures and locale strings count. Extension views are not core UI: the `extensions` label tracks them. Several labels can match one file. The security paths identify known boundaries and do not detect every security change.

## Human review before merge

Under [004.1.14](../../guidance/0004-ci.md#1-finishing-a-pull-request), either automatic label requires human review before merge. A PR can have both. Architecture and database schema changes also require it. They have no label of their own: the `database` area label is broader and does not require human review by itself. Agents publish all of these PRs to **Reviews**. Other PRs need green CI and the independent review for agent changes. The separate [benchmark rule](#benchmark-review-and-merge) reserves new benchmarks and budget changes for human review and merge. Only tickets whose PR needs a person’s review move to In Review; see [004.2.7](../../guidance/0004-ci.md#2-ci-completion).

- **`large-change`** (purple `6F42C1`). The [trusted script](../../../scripts/ci/pr-risk-labels.ts) adds it when GitHub reports at least 8,000 PR additions and removes it below that threshold. Count every added line without subtracting deletions. Work can start without size approval.
- **`visual-change`** (teal `006B75`). It is for new features and major visual changes. The workflow adds it from file paths and leaves it out when the PR is labeled `bug`. Provide a runnable demo in the PR or a screenshot for a small static fix. A screenshot cannot replace a required integration demo under 004.1.12.

The [visual-change globs](../../../.github/labeler.yml) match the core paths described above and the following paths under each of `{extensions,.pstdio/extensions}/*/`:

- `src/**/*.{tsx,jsx,css,scss,less,html}`
- `**/{webview,webviews,components,pages,views,ui,themes,styles}/**/*.{ts,js,tsx,jsx,html,css,scss,less,json}`
- `src/**/{,*-}{view,views,menu,toolbar,action-bar,theme,style,styles,webview,webviews,pages}.{js,ts}`
- `src/**/themes.{js,ts}`, `icons/**`, `assets/**/*.{svg,png,ico,webp,jpg,jpeg}` and `stories/**/*.tsx`

Each matching file must also pass these exclusions, including core files. A test alongside a visual change does not suppress the label.

```text
!**/{test,tests,__tests__,testing,test-helpers,test-utils,test-support,*-fixtures,e2e,mock,mocks,mock-data,__mocks__,fixtures,fixture,__fixtures__,helpers,docs,documentation,references,server,backend}/**
!**/*.{test,spec,server,helper,helpers,fixture,fixtures,d}.*
!**/{test,testing,spec,server,helper,helpers,utils,fixture,fixtures}.*
!**/*{test-fixture,test-support,test-helpers,test-utils,-fixture,-helper,-server}*
!**/utils/**/*.{js,ts}
!{extensions,.pstdio/extensions}/*/**/{webview,webviews,components,pages,views,ui}/**/{model,*-model,types,*-api,use-*,activity-links,ticket-properties-values,period}.{ts,js}
!**/{,*-}{story-runs,story-data,story-samples,mock-data}.*
!**/*.{md,mdx}
```

The final `any-glob-to-any-file` list in [the mapping](../../../.github/labeler.yml#L102) names extension entry points with UI contributions, other declarative view modules and Canvas rendering code by path. Shared JSX components under `utils` count as UI. Update that list when moving a view or adding one outside these naming conventions. Find candidates with `git grep -lE 'define(View|Page)\(' -- 'extensions/*/src/*.ts' '.pstdio/extensions/*/src/*.ts'`.

Check the actual diff for visual effects outside these paths. The workflow classifies filenames and size, and reads the `bug` label. It cannot verify human review or demo evidence.

## Bug fixes

Apply `bug` (red `D73A4A`) manually to a PR that only fixes behavior that was wrong. Such a PR needs no visual review, even when it changes UI files: the workflow removes `visual-change` as soon as the label is set, and adds it again if you remove `bug`. Do not use it for a PR that also adds a feature or changes the design. Green CI, the independent review and the `large-change` rule still apply.

## Breaking changes

Apply `breaking` (orange `F97316`) manually under [004.1.15](../../guidance/0004-ci.md#1-finishing-a-pull-request) when existing consumers must adapt. Examples include removing a public API, making an optional SDK argument required, renaming a CLI flag without an alias, or changing the meaning of a documented response field. A compatible addition or an internal refactor alone does not qualify.

Check the diff against the supported contract. In the PR’s **Downsides** section, name the affected callers, what stops working, and the migration path. For example, [#3044](https://github.com/pufflyai/prompt-studio/pull/3044) removes API calls and moves clients to paginated queries.

The workflow preserves this label because filenames and line counts cannot establish compatibility. Remove it if the PR restores compatibility. Existing review requirements and release holds still apply.

## Other labels

The PR author owns `waiting-for-release`. Add it to an extension PR that uses SDK or UI changes that are merged but not yet published to npm. Name the SDK or UI PR it waits for in the description. The `published_extensions` CI job fails on such a PR until the next release, so do not merge it. After the release, raise the extension's `@pstdio/sdk` or `@pstdio/ui` range to the published version, rerun CI, and remove the label once `published_extensions` passes. The workflow never manages this label.

`removed-from-queue` is not an area label. The **Merge queue removals** workflow manages it; see [When a PR leaves the queue](0015-ci-stages.md#when-a-pr-leaves-the-queue).

`ci:full` is not an area label. A person adds it to request separate full functional diagnostics for a same-repository PR. The trusted label handler dispatches the trusted base-branch Test and Build workflow with `profile=production` and the exact PR merge SHA as `source_sha`. That run reports `production_ci_passed`; it does not replace or delay the ordinary required `ci_passed` fast gate. Fork PRs receive an explicit manual diagnostic instruction instead of automatic dispatch. These functional diagnostics are not an immutable release certificate and do not replace P3 performance qualification. See [request deeper diagnostics](0015-ci-stages.md#extra-diagnostics).

`ci:windows` requests separate Windows source diagnostics through the same trusted handler, with `profile=windows` and the exact PR merge SHA. It runs the stable Windows unit/lint and database shards, desktop source and packaged tests, x64/ARM64 packaged CLI checks, Windows harness checks, and registered Bun quarantine evidence. Repository static checks also run. Its `windows_ci_passed` result is separate from the required `ci_passed` and full `production_ci_passed` results. It does not sign, publish, or certify a release or run the signed installation/update check. Forks require a maintainer to dispatch a reviewed repository ref. Remove and re-add the label to request a new run after pushing changes; keeping a label does not rerun diagnostics on each push. The label handler and dispatch profile become available after their workflow changes merge to the base branch.

## Benchmark review and merge

`benchmark` is a manual consequence label. Authors and agents must add it to every PR that changes benchmarks, their workloads, fixtures, metrics, budgets, harnesses or runners, including stacked PRs. It is outside `.github/labeler.yml`, so automatic area-label synchronization preserves it.

Read the current labels and diff before any merge action. If the PR adds a benchmark or changes a performance budget, leave review and merge to a human. Agents must not merge, enable auto-merge or enqueue it. Keep the label on every benchmark PR.

Agents may merge other benchmark changes, including harness, fixture, runner and metric-collection repairs, after green CI and all applicable reviews. The large and visual review rules still apply. Obtain [explicit authorization](0016-writing-benchmarks.md#human-authorization) for changes to frozen workload definitions and [approval for benchmark timeouts](../../guidance/0004-ci.md#3-ci-timeouts-and-performance-budgets) independently of merge eligibility.

## SDK and extension separation

`sdk-extension-separation` fails when synchronized labels contain both `sdk` and `extensions`. Split those changes into independently valid PRs. Merge compatible SDK preparation first, then extension adoption, then remove obsolete SDK behavior when consumers no longer need it. `extension-runtime` does not trigger this rule by itself.

For open PRs, the workflow publishes pending before classification, then success, failure, or error on the evaluated PR head commit. It evaluates immediately after label synchronization; bot label events are not needed. Manually deleting an area label triggers reclassification and cannot clear the rule. A changed head or base during classification produces an error on the old evaluated head, never success on a newer commit. Runs are serialized by PR with cancellation disabled.

Runs that find the PR closed before classification do not change labels or publish commit statuses. A status belongs to a commit SHA and may also gate an open PR. Reopening a PR starts fresh classification. A run that starts while open and observes closure during classification still reports a changed-snapshot error on its captured head.

The pinned labeler has GitHub API limits: the files endpoint returns at most 3,000 files and a PR holds at most 100 labels. The policy reports an error for a diff over 3,000 files, fewer than eleven free label slots before classification, or a full label list afterward. It never treats a partial classification as success. Remove unnecessary labels or split the diff, then rerun.

## Trusted execution

The workflow handles draft and fork PRs targeting `main` through `pull_request_target`. It reads the policy module and label mappings at the workflow's trusted commit SHA. It never checks out contribution code, installs dependencies, or runs contribution scripts. Changing policy files in a PR cannot activate those changes before merge.

Both actions are pinned to full commit SHAs. `actions/github-script` uses its Node 24 runtime to strip the trusted TypeScript module's types. The runner needs only contents read, PR write, and status write permissions. Labels must exist before rollout, so issue write permission is unnecessary.

The labeler includes additions and deletions using GitHub's `filename`. For a rename it matches the destination filename, not `previous_filename`. A move out of a mapped area therefore removes its old area label unless another changed file still matches. Review moves across boundaries with that behavior in mind.

## Maintain and rerun

Repository maintainers own the mappings. When a sensitive boundary moves, update `.github/labeler.yml`. Keep manual consequence labels out of that file. Create new repository labels before merging a mapping and update this guide when their meaning changes. Area labels and the manual `benchmark` label use amber (`D4A72C`). The manual `breaking` label uses orange (`F97316`) and `waiting-for-release` uses red (`B60205`).

After the policy reaches `main`, repeat this dispatch for each open PR targeting `main`, replacing 123 with its number. Check both review labels and the status on the current head.

```bash
gh workflow run pr-risk-labels.yml --ref main -f pr-number=123
```

Opening, reopening, pushing commits, editing the base, and editing labels also refresh classification. A failed or interrupted run needs a rerun. Label absence is not approval.

## Current enforcement

PS-78 implements PRD PS-76. The CI architecture retains the existing `ci_passed` required context and ALLGREEN merge queue (see [CI stages](0015-ci-stages.md)). It does not require replacing that context or weakening protection when the job layout changes. `sdk-extension-separation` remains advisory under the documented policy. Repository settings can change independently of this checkout; inspect the active ruleset and check identity before changing enforcement.

The area-label workflow evaluates pull request heads and manual dispatches.

After changing the policy, verify it on disposable PRs:

1. Check SDK plus database, SDK plus extensions, either alone, neither, overlapping security/runtime paths, and manual consequence labels.
2. Revert SDK changes and verify stale labels disappear. Delete a managed label and verify reclassification restores it.
3. Check forks, base changes, additions, deletions, and renames across mapped areas.
4. Check 7,999 and 8,000 additions in both directions. Check a core view, an extension view, a test-only diff and a PR matching both review labels.
5. Verify mixed-PR blocking before making the context required. Preserve existing rules and bypass settings.

A failing workflow alone does not enforce separation. Current whole-package mappings also flag documentation-only README changes in both areas; they do not distinguish public API changes from link repairs.

## Local validation

Use static checks for policy and configuration changes. Review the actual hosted permissions and merge gate with the disposable PR scenarios above; do not add a suite that tests workflow setup or label classification.
