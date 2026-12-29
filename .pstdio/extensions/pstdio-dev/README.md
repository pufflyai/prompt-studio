# Prompt Studio Dev extension

This repository-local extension prepares Prompt Studio worktrees, controls isolated development stacks, discovers high-impact issues, and tracks benchmark performance.

## Visual reviews

Open **Visual reviews** in project navigation. **To review** opens first, with updated demos ahead of new submissions. After each decision, the queue advances until you see **All caught up**. Expand **Changes requested**, **Rejected**, **Approved** or **Implemented** to revisit a decision.

Use **←** and **→** or the arrow buttons beside the PR to move between reviews within a group. In the carousel, swipe or use the chevrons beside the image counter to change screenshots. Click the image to expand it in a dialog. Press Escape or choose **Close preview** to return.

**Activity** below the demo shows the latest changes, decisions and feedback first. **Updated** means the evidence changed and needs another review. Activity covers the last 10 submissions per PR and the last 10 decisions per evidence set. Older entries may have no date.

**Approve** records approval for the entire displayed set. **Request changes** asks for a revision. **Reject** declines the demo. Both require a comment. A revised demo returns to **To review** with the earlier feedback in Activity. You can edit feedback or replace a decision. Each project keeps one current decision per evidence set. **Approve** also asks the agent session that handed off the review to merge the PR. If that session no longer exists, a new one starts. The other decisions send nothing. None of them changes GitHub or Planner directly. After the merge, the agent marks the review **Implemented**, which closes it to further decisions.

Choose **Open preview** beside the PR to try a live build. Each reviewer signs in to Cloud. Hover over the button to see its deadline in local time. After the deadline, **Preview expired** replaces the button. Screenshots remain available.

### Hand off a visual review

Before requesting visual review and after each revision, publish just your PR to the shared project. Verify that the screenshots and any preview show the revision you are handing off. For revisions, include a short `changes` note explaining what changed in response to feedback without navigation instructions. Only the note appears in Activity. The description and source stay in the handoff data. Republishing identical evidence keeps its activity unchanged. Capture each important state with synthetic data. Put a short JSON file and its PNG or JPEG files in a private directory outside the checkout. Paths are relative to the JSON file.

```json
{
  "pr": 123,
  "title": "Expand long replies",
  "description": "Collapsed and expanded replies.",
  "source": "UI Canvas · a1b2c3d4",
  "changes": "The expand button now spans the card.",
  "images": [
    { "label": "Collapsed", "path": "short.png" },
    { "label": "Expanded", "path": "full.png" }
  ]
}
```

Include a live preview whenever possible, especially for motion, keyboard input and multi-window changes. Reuse a matching, verified Cloud workspace or follow [the Cloud demo skill](../../../extensions/cloud-control/skills/launch-cloud-demo/SKILL.md) and [prepare its tour](../../../documentation/guides/development/0025-preview-tours.md). Verify the flow and add `"previewWorkspaceId": "<Cloud workspace UUID>"` to the JSON. The script asks Cloud Control for the stable signed-in link and deadline. Keep the link in the private project. Never put credentials, invitation links or preview URLs in the JSON, Git, Activity or PRs.

Run both commands from the root of your linked project worktree. Check that the returned source, screenshot count and preview deadline match the handoff.

```sh
bun .pstdio/extensions/pstdio-dev/src/visual-reviews/handoff.ts /private/path/review.json
pst pstdio.dev visual-reviews sync --pr 123
```

The script updates the default project gallery under the same lock as bulk imports. If another agent is publishing, wait for that write to finish and retry. The sync command refreshes open galleries. In the [handoff comment](../../../documentation/guidance/0008-planning.md#7-review-handoff-comments), direct the reviewer to **Visual reviews → #123**. If a preview is unavailable, omit `previewWorkspaceId`, publish the screenshots and explain the limitation. Required Cloud checks still apply.

To renew only the link, run sync, confirm the evidence still matches and use a JSON file with just `pr`, the returned `fingerprint` and the new `previewWorkspaceId`. Run both commands again. Omit the workspace ID in this form to remove a stopped preview. Changing a link keeps existing feedback.

### Replace the entire gallery

Use this only for a complete snapshot. It removes entries and live links absent from the import.

Choose **Open preview** beside the PR to try a live build. Each reviewer signs in to Cloud. Hover over the button to see its deadline in local time. After the deadline, **Preview expired** replaces the button. Screenshots remain available.

### Hand off a visual review

Before requesting visual review and after each revision, publish just your PR to the shared project. Verify that the screenshots and any preview show the revision you are handing off. Capture each important state with synthetic data. Put a short JSON file and its PNG or JPEG files in a private directory outside the checkout. Paths are relative to the JSON file.

```json
{
  "pr": 123,
  "title": "Expand long replies",
  "description": "Compare the collapsed reply with the full message.",
  "source": "UI Canvas · a1b2c3d4",
  "images": [
    { "label": "Collapsed", "path": "short.png" },
    { "label": "Expanded", "path": "full.png" }
  ]
}
```

Include a live preview whenever possible, especially for motion, keyboard input and multi-window changes. Reuse a matching, verified Cloud workspace or follow [the Cloud demo skill](../../../extensions/cloud-control/skills/launch-cloud-demo/SKILL.md) and [prepare its tour](../../../documentation/guides/development/0025-preview-tours.md). Verify the flow and add `"previewWorkspaceId": "<Cloud workspace UUID>"` to the JSON. The script asks Cloud Control for the stable signed-in link and deadline. Keep the link in the private project. Never put credentials, invitation links or preview URLs in the JSON, Git, Activity or PRs.

Run both commands from the root of your linked project worktree. Check that the returned source, screenshot count and preview deadline match the handoff.

```sh
bun .pstdio/extensions/pstdio-dev/src/visual-reviews/handoff.ts /private/path/review.json
pst pstdio.dev visual-reviews sync --pr 123
```

The script updates the default project gallery under the same lock as bulk imports. If another agent is publishing, wait for that write to finish and retry. The sync command refreshes open galleries. In the [handoff comment](../../../documentation/guidance/0008-planning.md#7-review-handoff-comments), direct the reviewer to **Visual reviews → #123**. If a preview is unavailable, omit `previewWorkspaceId`, publish the screenshots and explain the limitation. Required Cloud checks still apply.

To renew only the link, run sync, confirm the evidence still matches and use a JSON file with just `pr`, the returned `fingerprint` and the new `previewWorkspaceId`. Run both commands again. Omit the workspace ID in this form to remove a stopped preview. Changing a link keeps existing feedback.

### Replace the entire gallery

Use this only for a complete snapshot. It removes entries and live links absent from the import.

From the project root, import a standalone review gallery and reopen Visual reviews.

```sh
bun .pstdio/extensions/pstdio-dev/src/visual-reviews/import-gallery.ts /path/to/gallery.html
```

The importer reads the embedded JSON on the line `const data=[...],images={...};` without executing the HTML. Each row has the form `[title, prNumber, description, source, ["imageKey|caption"]]`. Each key maps to a PNG or JPEG data URL. The import replaces the displayed list with up to 100 PRs and stores screenshots under `.pstdio/extension-storage/pstdio.dev/visual-reviews/`. Changes to the text, source, or images create a fresh pending review. Identical sets retain their previous decisions. Run `pst pstdio.dev visual-reviews list` to see the current list and feedback.

Each successful import removes obsolete screenshot files. For recovery after an interrupted import, check the process ID in `visual-reviews/gallery.json.import/pid` under that storage directory. Only after confirming that no importer is running, move the leftover `gallery.json.import` directory aside and rerun the import. The existing gallery stays available until its replacement is complete.

For an interactive example using sample data, open **Dev tools → Visual reviews** in UI Canvas.

## Welcome tours

The tour highlights each control in the running app. Click it to perform the action and advance. **Next** appears when the next control is already visible. Choose **Skip tour** to dismiss the guide or **Dev tools → Restart tour** to start again with your changes intact.

Use `bun run demo --tour /tmp/tour.json --ref HEAD` to launch a Cloud preview with a welcome tour. For a local demo, use `bun run demo --local --tour /tmp/tour.json`. [Prepare and verify a tour](../../../documentation/guides/development/0025-preview-tours.md) using the [example](src/tour/example.json).

When a preview combines several changes, **Dev tools → Review tours** lists a tour for each one. Pick any tour, in any order. Finished and skipped tours are marked **Seen**.

## Feature flags

Use a dashboard with extension API 0.7. Open **Dev tools** in the status bar. The switches under **Feature flags** apply to every project on this installation.

- **Teams** shows team accounts in the project picker and the Teams panel when Prompt Studio Cloud is enabled.
- **Managed Extensions** adds the policy tab to Teams. Enable both flags to see it. Hiding the tab leaves existing requirements in force.

Changes persist after closing the widget. Turning off a flag leaves team memberships and project access intact.

## CLI commands

```sh
pst pstdio-dev workspace open-in-vscode --workspace-id <id>
pst pstdio-dev workspace open-in-isolation --workspace-id <id>
pst pstdio-dev workspace stop-isolation --workspace-id <id>
```

`open-in-vscode` opens the workspace worktree in VS Code. `open-in-isolation` opens the existing preview, starts it if stopped, or creates one if needed. It links its containers, volumes, network, image, build cache, and scratch to the workspace. Open **Related resources** in Workspaces to inspect them. `stop-isolation` reclaims the whole preview.

Prompt Studio Dev also cleans up registered previews after workspace deletion or worktree removal. It records the Docker daemon and scratch location before startup and queues a durable cleanup retry before teardown. Opening the project also recovers incomplete cleanup. New preview scratch lives under `scratch/<workspace-id>/pstdio-dev/` in Prompt Studio runtime storage, outside the checkout. Open an existing preview once after updating Prompt Studio Dev to register it for cleanup. Its existing scratch remains available until the preview is cleaned up.

Workspace creation does not install dependencies or start a build. Run targeted setup and validation explicitly with the repository’s `bun run test:review` command.

## Agent automations

Daily high-impact issue discovery, merge queue repair and release dry run repair are off by default. To opt in, open the **Automations** dropdown for **Prompt Studio Dev** in the project's **Extensions** settings and enable the schedules you want.

When enabled, **Daily high-impact issue discovery** starts a search at noon and creates a Planner ticket only when it reproduces a high-impact issue that has yet to be tracked.

## Performance

Expand **Performance** in the project navigation to open **Trends**, **Compare**, or **Runs**. Each destination keeps the project navigation visible. **Trends** shows every benchmark across releases, one line per platform. **Compare** compares two commits, or shows one commit's own results, and measures commits that have none. **Runs** lists benchmark runs on GitHub Actions. Its native **New run** attached menu selects commits, suites, and platforms and skips commits that already have results. Close the menu with its divider; reopening retains its draft. Results are cached in extension storage; see [Benchmark results](../../../documentation/references/performance/0006-benchmark-results.md).

```sh
pst pstdio-dev benchmarks sync
pst pstdio-dev benchmarks start-run --commits pstdio@0.45.0 --commits main --platforms linux-x64
```

The pages use your GitHub CLI login. Run `gh auth login` in this repository first.

## Release pipeline health

Open **Release health** from the project navigation to see the release charts and run evidence on one dashboard. Use **Edit dashboard** on the right of the toolbar to arrange widgets for the open page.

**Release blockers** counts failed, timed-out or canceled jobs. A failing test job counts once even if multiple assertions fail. A cleanup or setup failure also counts. The chart excludes quarantine and performance cases and avoids counting the same failure again at validation and certification. When only summary gates fail, the chart counts one blocker. When another job fails, it treats gate failures as consequences. This can undercount independent gate failures. Check the linked jobs for details. Each period shows the latest candidate and a smaller dot for an earlier higher count. A build-only nightly cannot clear a production failure.

The test repair estimate uses the existing per-category time estimates for failed tests. Scheduling, setup, review, certification and publication have no fixed estimate. Completed run duration includes queue time and earlier attempts. Pending and incomplete results show known blockers or an unknown count until there is enough evidence. The run table links to the underlying jobs.

**Range** and **Aggregation** apply to the dashboard charts. Choose the last 7, 30, or 90 days or all available history, grouped by day, week, or month in UTC. The last 7 days can also be grouped by hour. Weeks start on Monday. The range also applies to the **Release runs** widget, where each run has its duration, GitHub link, and verification evidence.

Under **Edit dashboard**, add a **Scatterplot** or **Ring chart** with the **Release run analysis** source. The scatterplot places one point for each timed run with test evidence, using duration and failed test count. Its colors identify verification outcomes. The ring shows the share of those runs in each outcome.

**PR merge themes** shows semantic groups from a project analysis. Choose a theme and switch between merge count and share of all merges. Select **All time** and **Month** to see the full history. Merges without an assignment appear as **Unclassified**.

The chart reads `releases/merge-themes.json` from the `pstdio.dev` extension's project storage. To update it, replace the file with a version 1 snapshot containing `repository` (GitHub owner/name), `analyzedAt` (UTC timestamp), `names` (theme labels in display order), and `byPull` (PR number to zero-based theme index). Refresh Release health to load the snapshot. Assignments apply to PRs merged through the snapshot timestamp.

**Bug failure patterns** shows analyzed bug-fix PRs by pattern. View fix counts or each pattern’s share of analyzed fixes, and select a pattern to see its history. The default stack shows **Validation or delivery only** separately. The patterns describe what the fixes addressed, and the date shows the analysis cutoff.

This widget reads `releases/bug-failure-patterns.json` in the same snapshot format. Its `validationIndices` array identifies the patterns that belong to validation or delivery.

Dashed vertical lines mark GitHub publication dates for `pstdio@` releases. When several releases fall in the same bucket, the tooltip lists each tag and timestamp. The test charts sum recorded executions and average completed run durations. Dates outside the available workflow history have gaps in the test charts.

Select a legend item in **PR merges** or **Total tests** to show that category. Select the same item again to restore the full stack.

**PR merges** stacks GitHub pull request merges by **Bug**, **Feature**, and **Chore**. The tooltip shows the total and all three counts for each bar. A failed refresh keeps the last saved counts and shows a warning on **Overview**.

Each PR has one category. The extension uses the project's saved GPT-6 Luna classifications for the historical backfill and uses title conventions for later PRs. The CLI exposes daily `pullRequestMerges` and weekly `pullRequestMergesWeekly` with counts under `categories`.

**Velocity** multiplies the number of merged feature PRs by their average complexity in each day or week. It reads the Complexity rating of the Planner ticket in the PR title, one ticket at a time. Each refresh rereads tickets of features merged in the last 30 days and tickets it has not read yet; older ratings come from the saved timeline. The default scale gives Simple, Moderate, and Complex 1, 2, and 3 points. Features without a rating use the middle weight. The tooltip and CLI report how many feature PRs used that default.

**Estimated bugs per feature** divides follow-up bug-fix PRs attributed to a feature by all feature PRs merged in the selected period. A fix counts toward the period when its originating feature merged. The saved Luna audit records the PR numbers, evidence, and confidence for explicit and inferred links, and identifies fixes with no reliable origin. The chart uses one merged fix PR as a proxy for one bug and includes fixes merged after their origin and through the review date. Recent features have had less time to receive fixes. The CLI exposes period counts under `bugOrigins` and review totals under `bugOriginCoverage`.

The panel reads runner summaries, including quarantined cases, through your GitHub CLI login. It collects on first open and checks for new runs and publications every five minutes while visible. Manual and daily refreshes also collect PR history. Completed job counts are cached under this extension's project storage. Missing reports and unavailable logs remain explicit. A refresh preserves previous results if GitHub is unavailable. The initial history covers the latest ten release candidates among the latest 100 workflow runs, including main pushes that resume an unpublished release. Pushes that only update the version PR do not count toward that limit.

```sh
pst pstdio.dev release-health sync
pst pstdio.dev release-health history
pst pstdio.dev release-health inspect
pst pstdio.dev release-health inspect --run-id 43304493970
```

All release-health data is available as CLI JSON. `sync` starts or reuses a background refresh. `history` returns the cached PR merge counts, release runs, test evidence, and collection errors shown on the page. Each run reports `blockingJobs`, `jobsWithoutTestFailures`, `testRepairHours` and `partial`. Unknown counts, estimates and publication state use `null`. Its `sync` field contains the background run's ID, exact status, timestamps, result, and structured error. It is `null` before a refresh or after that automation record expires. `syncedAt` records when the release scan finished. Check individual run errors for incomplete evidence.

```sh
# Inspect refresh state without opening the page.
pst pstdio.dev release-health history | jq '{syncedAt, syncing, error, sync}'
# Read the daily merge counts and their refresh error, if any.
pst pstdio.dev release-health history | jq '{pullRequestMerges, pullRequestMergesError}'
# Read the newest cached run, including every chart value and failure detail.
pst pstdio.dev release-health history | jq '.runs | reverse | .[0]'
```

`inspect` compares the latest GitHub release workflow run, or the requested run ID, with its cached evidence. It returns live run metadata and job statuses, the cached result (or `null`), sync state, collection limits, and an eligibility decision with its reason. If GitHub's job request fails, the command preserves run metadata, cached evidence and sync status, reports the error, and returns `null` for jobs and eligibility. Inspection uses the same eligibility rule as collection and does not download logs or change the cache. Eligibility does not imply a run is already cached: collection scans at most 100 workflow runs and processes the latest ten eligible candidates per refresh. Each scan can also repair up to three previously cached runs with incomplete results or missing Windows failures. Older runs outside the discovery window are eligible for this recovery for 30 days. The Runs table shows cached runs newest first; chart history stays oldest first.

## Diagnostics

Expand **Diagnostics** in the project navigation to open **Startup timeline** or **Storage**. Both read the files of the runtime they run in (`$PSTDIO_HOME`, by default `~/.pstdio`) and change nothing.

**Startup timeline** groups the runtime's `runtime.startup.phase`, `runtime.setup.phase`, and shutdown log lines from `logs.jsonl` into launches, newest first. **Range** filters launches to the last 7, 30, or 90 days, or all available history. **Aggregation** groups the startup chart by day, week, or month in UTC; weeks start on Monday. The chart shows each period's average time to a ready runtime and average slowest project setup, and its tooltip adds the launch count and slowest ready time. Select a launch in the chart or the table to see its startup steps and every project setup as a waterfall, including nested steps, the wait between a ready runtime and the first setup, and setups cut short by quitting (`interrupted`) or by a failed step.

**Storage** shows the latest report and measures a new one on demand in about 20 seconds as a background job. The database section reads the PGlite data directory without opening it: on-disk size per table split into rows, out-of-line large values (TOAST), and indexes, plus `storage_documents` bytes per owner and document kind, live versus dead. A warning appears when large values exceed a quarter of the database, because the database should hold references only ([0006.2.16](../../../documentation/guidance/0006-engineering.md#2-system-design)). The files section sizes every entry of the app data folder, each `storage/` area, and this project's extension storage folders. Worktrees under `workspaces/` are skipped.

Select a known database table to inspect its definition in **Schema**, or search and filter the table list there. Table details include columns, primary keys, nullability, defaults, enum values, indexes, and foreign keys. Select a foreign key to open its referenced table. **Graph** shows the entire schema with primary and foreign key columns. Choose a table to show all columns in that table and its direct relationships. Use the shared diagram controls to zoom, pan, or open fullscreen.

Definitions come from the newest checked-in PostgreSQL snapshot in `packages/pst-db/drizzle/meta`, read from the project's default workspace. They describe the declared schema and can differ from the running database. **Reload schema** reads the snapshot again without measuring files or opening the database.

```sh
pst pstdio.dev diagnostics startup-timeline
pst pstdio.dev diagnostics storage-refresh
pst pstdio.dev diagnostics storage-report
pst pstdio.dev diagnostics database-schema
```

## Session insights

Open **Session insights** in the project navigation to sort this project's agent sessions into successes and failure modes, then turn repeated failures into skills and documentation. A session's status says whether the run ended, not whether it worked, so the extension reads the conversations in two stages:

1. **Scan** reads new or changed sessions and records signals: corrections, resume nudges, tool failures, errors and exits. It settles infrastructure failures and clean single-request successes and flags everything else for review. It makes no model calls.
2. **Review** (**Review with agent** in the table) starts an agent session with the [Analyze agent sessions](skills/analyze-agent-sessions/SKILL.md) skill. The agent reads bounded transcripts, records a verdict with evidence and a lesson, and drafts skill and documentation proposals from the report. It does not edit repository guidance itself.

Agent verdicts outrank heuristics. A later scan keeps them unless the session gains new turns, and then flags it for review again. The table starts on **Failures**, grouped by failure mode; other views show sessions that need review, successes, infrastructure failures and everything. Open a row to go to the session. Sessions from `*.fake` test harnesses, running sessions and the review agent's own sessions are skipped. The taxonomy and the usual fix for each mode live in [`src/insights/taxonomy.ts`](src/insights/taxonomy.ts).

```sh
pst pstdio.dev insights scan                          # --rescan re-reads unchanged sessions
pst pstdio.dev insights list --needs-review           # what an agent should classify next
pst pstdio.dev insights transcript --session-id <id>  # bounded digest of one session
pst pstdio.dev insights classify --session-id <id> --outcome partial --failure-mode unwanted_action \
  --evidence 'User: "..."' --lesson "..." --remediation-target AGENTS.md
pst pstdio.dev insights report --agent-only           # Markdown grouped by mode, lessons and fix targets
pst pstdio.dev insights taxonomy                      # outcomes and failure modes
pst pstdio.dev insights review --limit 30             # start a review agent
```

Reports go to `.pstdio/extension-storage/pstdio.dev/reports/`.

## Merge queue repair

When enabled, the automation checks every five minutes for pull requests that GitHub removed from the merge queue. It lists open pull requests with the `removed-from-queue` label, which the Merge queue removals workflow manages. For each one, it creates a workspace from the pull request's branch and starts a session that reproduces and fixes the failure, then pushes to the same branch. A pull request gets one repair session per queue removal, identified by its latest removal event's timestamp. A repair's own push does not start another session. A later removal after requeueing can start a fresh repair. Session history includes older pages and archived sessions. If one pull request's repair cannot start, the command tries the others before reporting the failed pull requests and their errors. Pull requests from forks are skipped. The command needs an authenticated `gh` CLI.

## Release dry run repair

The Release Dry Run workflow verifies the next stable candidate at 09:00 and 21:00 UTC. When enabled, this automation checks every ten minutes for the newest finished dry run that the Release Dry Run workflow started. It ignores verify runs a person or agent dispatches from Release Packages directly: whoever starts such a run owns its failures. To use automated repair, confirm the schedule is enabled and dispatch Release Dry Run before the candidate has a verify run. If the workflow skips a candidate with an existing verify run, whoever started that run keeps ownership. If the dry run failed, the automation creates a workspace from `origin/main` and starts one session with the [fix-release-pipeline](skills/fix-release-pipeline/SKILL.md) skill and the run's failed jobs. The session fixes every failure in one pull request, merges it after review, and starts one confirmation dry run.

Only one repair or escalation session runs at a time, and a session waiting for input still counts. A failed run gets at most one repair session. A newer run, including a rerun that is still going, replaces older failures. When the same job fails three dry runs in a row with a repair after each, the automation starts an escalation session instead. That session changes no code: it files a planner ticket with the evidence and asks the maintainer to decide. Escalated jobs stay with the maintainer until a green dry run ends the red streak: later repairs in that streak leave them alone, and other failing jobs still get repaired. The command needs an authenticated `gh` CLI.

## Skills

[Hand off a visual review](skills/hand-off-visual-review/SKILL.md) covers publishing a PR to **Visual reviews**, acting on feedback and merging after approval.

[Prune tests](skills/prune-tests/SKILL.md) removes duplicate tests and checks that guard no intended behavior. Pass an optional path to limit the review.

[Patch release](skills/patch-release/SKILL.md) prepares and verifies fixes for the current stable release, then publishes them when requested. It keeps unrelated main changes out of the patch and uses the existing signing identity.

[Discord release announcement](skills/discord-release-announcement/SKILL.md) helps agents draft, publish, and update Prompt Studio release announcements. It covers Discord formatting, release links, screenshots, blog GIFs, alt text, and publication checks. Publishing requires a user request to send or publish the announcement.

[Analyze agent sessions](skills/analyze-agent-sessions/SKILL.md) classifies past agent sessions as successes or failure modes through the `pst pstdio.dev insights` commands, then drafts skill and documentation proposals from repeated failures.

[Write a blog post](skills/write-blog-post/SKILL.md) helps agents write, illustrate, preview, and publish blog posts. It covers release post structure, benchmark charts, GIFs, screenshots, code examples, drafts, and publication checks. Its [bento chart script](skills/write-blog-post/scripts/bento-chart.ts) draws benchmark charts as paired light and dark SVGs.
