---
name: fix-release-pipeline
description: Get Prompt Studio's release pipeline (nightly, verify or stable Release Packages runs) green in one pass. Find every blocker at once, run the release-only gates locally, triage by root cause, fix in parallel and verify before dispatching the next run. Use when a nightly fails to publish, a verify or stable run is red, or the user asks to make the release pipeline green or stable.
metadata:
  version: 0.0.5
---

# Fix the release pipeline in one pass

A Release Packages run takes about an hour. Fixing blockers one run at a time multiplies that. The goal is to know **every** blocker within the first hour, fix them all in parallel, and dispatch the next run only after the release-only gates pass locally.

Loading this skill authorizes no stable publication. Dispatching nightly or `verify` runs is fine when the user asked for a green pipeline or a nightly.

## Loop mode

The `release-dry-run-repair` automation starts a session with this skill when a twice-daily release dry run fails. Its prompt lists the failed jobs. In loop mode, the prompt's rules take precedence over the sections below:

- Don't dispatch a release run at the start. The failed dry run is the run to read.
- Use one pull request for every failure, not one per root cause, and no coordination issue.
- Quarantine or delete a flake instead of fixing it: a test that passed in another dry run with no change to the test or the code it covers.
- After merging, start exactly one confirmation run with `gh workflow run release-dry-run.yml --ref main`. Never dispatch `stable`.

## 1. Start everything at once (first 10 minutes)

Do all of these in parallel. Don't wait for one before starting the next.

1. **Dispatch a release run** from `main`, even if you expect test failures. It is the only place release tooling, signing, upgrade and publication run.
   - A run you dispatch from Release Packages is yours: the `release-dry-run-repair` automation only repairs runs that the Release Dry Run workflow started, so it will not fix your run's failures. To use automated repair, first confirm the schedule is enabled in Prompt Studio and the candidate has no existing verify run. Dispatch `gh workflow run release-dry-run.yml --ref main` and confirm it started a verify run before handing off. Keep ownership of a directly dispatched run if the schedule is disabled or Release Dry Run skips the candidate.
   - Nightly: `gh workflow run release-packages.yml --ref main -f channel=nightly`
   - Verify the version candidate: `-f channel=verify -f source_sha=<head of changeset-release/main>`
2. **Run the release-only gates locally** from a Prompt Studio workspace on `origin/main` (`pst workspaces create --provider pstdio.worktree --params '{"base":"origin/main"}'`):
   - Versioning: `bunx changeset status`. A changeset that names a package in `.changeset/config.json`'s `ignore` list alongside other packages fails `plan` ("Mixed changesets…").
   - Upgrade paths. For verify/stable repairs, build a candidate with `PSTDIO_BUILD_RELEASE_CHANNEL=stable bun run build -- --scope pstdio --include-dependencies` so it embeds the immutable published starter archives, matching release packaging. For a nightly repair, use `PSTDIO_BUILD_RELEASE_CHANNEL=nightly` instead so the build includes compatible prerelease starter packages just as Release Packages does. A development build can embed different checkout bytes under an already published version and correctly fail upgrade integrity checks. Then run `bun --no-env-file packages/e2e/src/packaged/project-upgrade.ts --candidate dist/pstdio --candidate-ref <sha> --from <tag>` for **both** the latest published nightly and the latest stable tag. `publish_nightly` requires the nightly-to-nightly upgrade to pass.
   - Lint at error level, which CI's truncated output can hide: `bunx biome check --diagnostic-level=error .`
3. **Read the last completed release run** with `gh run view <id> --json jobs`, so you know every failing job, not only the first.
   - Read the full output of `validation_results` too. It lists problems that no job is marked failed for, such as `Browser selection never reported: <file>`, which happens when every test in a spec is quarantined.
   - Treat `cancelled` and `timed_out` jobs as failures. A cancelled shard hides whatever tests it never reached.
   - Check each failing test's history across the last 5–10 runs (grep the job logs for its `✓`/`✘` line). A test that fails once in three runs is a flake to fix now, not something to rediscover in later runs. Playwright retries are 0 here, so a first-attempt `✘` is a real failure even if the job ended green or cancelled.
4. **Open or update one coordination issue on GitHub.** List each failure group, its owner or PR, and the maintainer's decisions. Comment on related PRs so other agents can claim work. Check open PRs (`gh pr list`) and active `Repair release dry run:` sessions (`pst sessions list`) before starting anything, because another agent may already own a group.

## 2. Triage every failure by root cause

Follow the repository timeout policy in `documentation/guidance/0004-ci.md`, rules 0004.3.3 and 0004.3.4: ordinary functional test, fixture, hook, readiness and functional-only job allowances may be adjusted without separate approval. Keep finite allowances, preserve the workload and assertions, and verify affected behavior and cleanup. Benchmark budgets and benchmark execution allowances require approval for the exact new value, including shared settings that also affect benchmarks.

Collect all failing tests and jobs from the run and the local gates into one list, then group them:

| Kind | Typical signal | Usual fix |
| --- | --- | --- |
| Release tooling | `plan` fails, a changeset error, `startup_failure` | Fix the changeset or workflow config |
| Upgrade path | `nightly_upgrade` / `project-upgrade` fails | Product fix (retired extension, adoption, migration) or the check's wait |
| Product regression | Many journeys fail after one merge | `git log <last green>..<red>` and bisect the culprit PR |
| Spec drift | A journey waits for retired UI after an intentional product change | Update the spec to the new user path and keep its assertions |
| Platform-only | Windows `EBUSY`/`EPERM`, macOS timing | Native fix, verified with the `ci:windows` diagnostic |
| Time limit | A job is cancelled at its `timeout-minutes` | Find the slow phase. Adjust an ordinary functional allowance or split the work under the timeout policy |
| Performance | P3 or B1–B8 limit misses | Since the release split, performance no longer gates certification. Check the current policy before treating it as a blocker |
| Flake | Passes and fails on the same code | Prove it with several CI samples, then fix, or quarantine with evidence |
| Job time limit, no failing test | A shard is `cancelled` near its `timeout-minutes` while every finished test passed | Compare passing durations with the limit. Adjust a functional-only job allowance or add shards in `scripts/ci/test-selection.ts`; benchmark-related limits follow the approval rule |
| Artifact infrastructure | `None of the provided artifact IDs were found`, `CreateArtifact` timeouts | Downloads go through `.github/actions/download-artifact-by-id`, because download-artifact v4 lists only 100 artifacts. Diagnostic uploads must not fail a passed check |
| Lost webview click | A click into an extension webview has no effect right after a popover opens | Wait for the host to paint first (trial-click the host iframe). See lessons-learned 0033 |

Failures hide behind each other. A cancelled shard hides the tests it never ran, and one red job can mask a broken summary check. After fixing a batch, read everything the next run reports again, including the summary jobs.

Frozen benchmark sources are the workflows and helpers hashed by `packages/benchmarks/catalog.lock.json`, for example `production-desktop.yml` and `packages/e2e/src/packaged/packaged-serve-helpers.ts`. Label changes to these sources `benchmark` and recompute the digest. Obtain explicit authorization for semantic workload changes under 005.10 and exact budget or benchmark timeout changes under 004.3.3. Run `bun run verify:benchmarks` before pushing any CI or e2e helper change.

A failure that appears only after a merge is a regression in that merge. Find the merge before patching specs.

## 3. Fix in parallel, one batch

- Give each root cause to a separate agent or PR. Ask the user to raise the concurrent-subagent limit for release work if it is 1.
- Ask the user **up front** for every product decision the failures need (intended behaviour, budgets, benchmark-related timeouts, overrides), in one question set rather than one per run.
- Keep fixes small and owned: one root cause per PR, a regression test that fails before the fix, and a changeset only when a shipped package changes.
- Have each PR reviewed independently under 004.1.13 (`documentation/guidance/0004-ci.md`) before queueing. Reviews catch fixes that weaken assertions or block unrelated upgrades.
- Apply the timeout policy above; ordinary functional allowance adjustments need no separate approval. Do not add retries or skip platforms without the user's explicit approval.
- When time is short and the user asks for it, quarantine cases that take longer to fix. Add them to `scripts/ci/test-quarantine.json` with owner, evidence and removal criteria, scoped to the failing platforms. Verify with `CI_PROFILE=production RELEASE_CHANNEL=nightly bun scripts/ci/pull-request-ci-scope.ts` that stable runs list them as `quarantineIds`.
- If the user explicitly overrides a release gate, keep the check running and reporting, and mark the gate `TEMPORARY` with a comment saying to restore it before the stable release.

## 4. Land and dispatch

1. Read the current PR labels immediately before any merge or queue action. Inspect the current diff. Leave new benchmarks and budget changes for human review and merge under 004.1.11. Never enqueue those PRs, merge them or enable auto-merge. Keep the `benchmark` label on all benchmark changes. For other PRs, queue only when CI is green and review is resolved, using `enqueuePullRequest`. Queue the eligible PR that unblocks publication first.
2. Two PRs that each need the other's spec fix: merge one branch into the other and land them together.
3. A branch in the merge queue can't be pushed. Put follow-ups on a new branch.
4. A background hand-off loop must re-read the current labels immediately before each queue attempt. Check the latest diff again and stop automatic queueing for new benchmarks or budget changes. Apply 004.1.13 and 004.1.14 to all eligible PRs. For other PRs, queue only when the current head checks are green and review is resolved, then dispatch the next run after it merges.
5. Dispatch the next run only after the local release gates pass on the merged code.

## 5. Prove stability

- "Green" means the release dry run (`verify`) or the `stable` run passes `certify` with every production validation job. A nightly is green when `publish_nightly` succeeds; it no longer runs production validation.
- "Stable" means at least two or three consecutive complete runs with no new failures and no flakes. Keep one run going while fixes land.
- Record follow-ups for anything quarantined, overridden or left as a known limitation on the coordination issue before calling the pipeline ready.

## Useful commands

```sh
# Failed jobs of a run, in order
gh run view <run> --json jobs --jq '.jobs[]|select(.conclusion=="failure")|"\(.completedAt) \(.name)"' | sort

# A job's log without terminal escapes
gh api --allow-escape-sequences repos/pufflyai/prompt-studio/actions/jobs/<job>/logs | sed 's/\x1b\[[0-9;]*m//g'

# Which step of a job failed
gh run view <run> --json jobs --jq '.jobs[]|select(.name=="plan")|.steps[]|select(.conclusion=="failure")|.name'

# Required checks of a PR head, ignoring optional reviewers
gh api "repos/pufflyai/prompt-studio/commits/<sha>/check-runs?per_page=100" \
  --jq '[.check_runs[]|select(.conclusion!="skipped" and (.name|test("copilot")|not))|(.conclusion // "pending")]'

# Inspect current labels and diff. Never queue new benchmarks or budget changes.
gh pr view <n> --json labels --jq '.labels[].name'
gh pr diff <n>

# Queue only an eligible PR after CI and review pass.
gh api graphql -f query='mutation($id:ID!){enqueuePullRequest(input:{pullRequestId:$id}){mergeQueueEntry{position}}}' \
  -f id="$(gh pr view <n> --json id -q .id)"
```
