# Temporary flaky test quarantine

Proposed: 2026-10-23

Status: Accepted. The user authorized retaining confirmed flaky cases in quarantine on 2026-11-17, superseding the 2026-11-14 removal-only cleanup.

## Intended behavior

Supported product contracts should block their owning CI stage through reliable first-attempt tests. Preserve failure evidence so coverage can be restored after its cause is fixed.

## External limitation

Hosted cold-start variance and browser, filesystem, process, and shutdown failures remain case-specific. Retries do not prove reliability, and unapproved limit increases are forbidden.

## Temporary decision

1. Keep confirmed intermittent cases in the [registry](../../scripts/ci/test-quarantine.json), selected by exact title, owning file and affected platform. Each entry names its owner, failure/pass evidence and removal criteria. Keep assertions and workloads unchanged. Browser entries retain the observed failure signature; a different case failure remains blocking.
2. Run each registered case once in its separate quarantine lane. Report an observed known-case failure as `quarantined-failure`, separately from stable success. Deterministic product defects, missing benchmark ceilings and setup failures stay blocking.
3. Execute registered cases with their existing assertions and workload; record any separately authorized execution allowance change. Keep setup and build failures blocking. Reject skipped cases, missing reports, retries, incomplete execution, and unknown failed or cancelled jobs.
4. Require native execution evidence and report diagnostic failures separately from stable CI success.

## Limitations and isolation

The packaged harness smoke records the real upgrade responses, then executes its original source-change assertions once in a separate process through `test:packaged:harnesses`. Its report is required on each release desktop target. Only the registered same-content `did not upgrade` failures and the exact Intel macOS Claude availability signature below are quarantined; setup, every other availability failure, model discovery, first replies and same-session follow-ups remain blocking. PS-1371 owns these cases and their restoration criteria in the registry. The unchanged assertions passed [dry run 46210598424](https://github.com/pufflyai/prompt-studio/actions/runs/46210598424) and failed [dry run 46245551605](https://github.com/pufflyai/prompt-studio/actions/runs/46245551605) after the published baseline moved from 0.48.0 to 0.49.0. Both harnesses were already 0.48.1 in the newer baseline; no product code changes are authorized for this flake.

The first post-upgrade Claude Code availability probe exceeded its unchanged 3-second deadline on Intel macOS in [dry run 46613152711](https://github.com/pufflyai/prompt-studio/actions/runs/46613152711), after passing [dry run 46570131273](https://github.com/pufflyai/prompt-studio/actions/runs/46570131273) against the 0.49.0 baseline. The failing run used the newly published 0.50.0 baseline. The smoke, harnesses, CLI versions, detection and extension host code did not change between candidates. The original immutable candidate also passed against 0.50.0 on all four native targets in [diagnostic 46617565186](https://github.com/pufflyai/prompt-studio/actions/runs/46617565186). PS-1371 owns this exact platform and signature. Record the original response once and execute the original availability assertion in the required separate process; keep models and both conversation turns blocking. Restore it after a cause repair and first-attempt Intel macOS evidence with the original deadline and workload. Missing observations or any other unavailable harness or reason stay blocking.

The two Planner Auto Build readback cases owned by PS-1331 also reproduced their existing timeout and busy-write signatures on Darwin arm64 in [local review evidence](https://github.com/pufflyai/prompt-studio/pull/2693#issuecomment-7309053259). Both unchanged cases passed [dry run 46570131273](https://github.com/pufflyai/prompt-studio/actions/runs/46570131273/job/142385946771) and [dry run 46512763561](https://github.com/pufflyai/prompt-studio/actions/runs/46512763561/job/142195627948). Keep Linux x64 and Darwin arm64 registrations separate so other targets remain blocking. Execute both cases once in their owning quarantine lane and restore them together after a cause repair and first-attempt proof on each affected target, with their original assertions and allowances.

The prepared-host acceptance and in-flight runtime-cache cases on Darwin arm64 are owned by PS-1438; [local failure evidence](https://github.com/pufflyai/prompt-studio/pull/2693#issuecomment-7309277148) compares them with their [unchanged passing dry run](https://github.com/pufflyai/prompt-studio/actions/runs/46570131273/job/142387250450). Bun terminates test-owned subprocesses at the original 5-second case deadline, before `afterEach` can drain their bodies. Quarantine-only test fixtures therefore use a Worker as subprocess supervisor while the unchanged scenario still executes on a normal Bun main thread. The original case deadline and assertions remain intact. A separate finite 120-second functional cleanup hook drains the result, stops the exact owned process tree if it does not settle, and keeps late assertions, child errors and incomplete cleanup blocking. Stable execution remains direct. Remove this isolation when PS-1438 repairs the cause and restores first-attempt native coverage.

PS-1438 also owns the Darwin arm64 catalog-discovery, disabled-connection and initial root-attachment API cases. Their original assertions and 30-second execution allowances remain unchanged; [catalog and connection evidence](https://github.com/pufflyai/prompt-studio/pull/2693#issuecomment-7309446914) and [root-attachment evidence](https://github.com/pufflyai/prompt-studio/pull/2693#issuecomment-7309564569) link the unchanged passing dry-run cases and local failures. Only the registered exact titles and failure signatures enter quarantine. Disk-full setup cascades are not quarantined, and unknown or cleanup errors remain blocking. Restore these cases after a cause repair and first-attempt native evidence.

A quarantined failure does not certify that behavior; it preserves executable coverage and diagnostic evidence while stable checks remain reliable. Removing a failed case leaves a coverage gap. The cleanup removed desktop launch and warm-relaunch cases, several workbench benchmarks, and four navigation metric/request cases. Retained navigation measurements keep their full workload, sample count, and existing budgets.

## Removal

Restore each quarantined case to the stable lane after repairing its cause and obtaining first-attempt native evidence with unchanged assertions and workload. Remove the diagnostic mechanism when it is no longer needed. Do not re-add meta tests for the registry, runners, fixtures, reports, or suite selection.
