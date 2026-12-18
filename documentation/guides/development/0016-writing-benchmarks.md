# Frozen critical workload benchmarks

PS-233 authorizes the eight critical release scenarios. PS-309 adds the on-demand Notes benchmark. The executable owners are [suites.ts](../../../packages/benchmarks/src/suites.ts), the [scenario manifest](../../../packages/benchmarks/src/catalog/scenarios.ts) and [catalog lock](../../../packages/benchmarks/catalog.lock.json). See the [disposition and qualification ledger](../../references/performance/0009-frozen-workload-ledger.md).

## Human authorization

After this consolidation, agents must not add, delete, replace, resize, reorder, relax or extend scenarios, metrics, fixtures, variants or platforms without an explicit human instruction identifying that change. Do not automatically add a benchmark for a feature. Ordinary product regression tests remain allowed. Never add tests of benchmark setup, instrumentation, selection or reports.

`bun run verify:benchmarks` checks the nine authorized entry points, single case registration, metric allowlist and source digest. Executable workload/fixture/runner source is included in the digest, so grouping another loop or case under an existing ID changes the reviewed source. Formatting and comments do not change the TypeScript digest. A harness repair can keep the scenario version and fixture identity when semantics are unchanged.

A self-edited lock does not authorize a change. Label every benchmark PR `benchmark`. Only new benchmarks and changes to performance budgets require human review and merge under [004.1.11](../../guidance/0004-ci.md#1-finishing-a-pull-request). Agents may merge other authorized changes after green CI and the usual reviews. For example, repairing a fixture loader while preserving the data and order follows normal review. Resizing the fixture requires explicit authorization even when an agent can merge the PR. See [PR labels](0004-pull-request-labels.md#benchmark-review-and-merge).

## Scenarios and hosts

| ID | Fixed workload | Owning hosts |
| --- | --- | --- |
| B1 | Empty-home first installed launch: window, authenticated API, default tools, usable workbench, first interaction | Linux x64, Apple Silicon Mac, Windows x64 |
| B2 | Fresh-process saved project: 100 messages, file, idle terminal | Linux x64, Apple Silicon Mac, Windows x64 |
| B3 | Same saved project, attach to an already-running owned runtime | Linux x64, Apple Silicon Mac, Windows x64 |
| B4 | Two populated projects; 30 turns × 8 updates × 25ms, one tool result per turn, 28 consecutive reasoning/tool-only turns; foreground actions and cancel a second replay | Linux x64, Apple Silicon Mac, Windows x64 |
| B5 | Same saved fixture; 30s settle, forty fixed 15s action cycles; whole process tree sampled every 500ms | Linux x64, Apple Silicon Mac, Windows x64 |
| B6 | 1,000 Planner tickets, three edits each, one saved filtered list; cold actionable content, search, page, move, reopen | Linux x64, Apple Silicon Mac, Windows x64 |
| B7 | 10,000 deterministic records with three history edits; cold/warm page of 100, one edit, read during 100-record write/maintenance | Linux x64, Apple Silicon Mac, Windows x64 |
| B8 | One idle-session runtime crash; feedback, restored authenticated API/tools/content, first action, persisted data and cleanup | Linux x64, Apple Silicon Mac, Windows x64 |
| B9 | New note with 100 existing notes; loaded Notes sidebar; first click to focused, painted text and Markdown save verification | Apple Silicon Mac, Chromium, on demand |

Every B1–B8 scenario runs once on each of the three hosts in nightly and stable validation: **24 scenario/host combinations** per candidate. Intel Mac is excluded. The manual workflow and Performance run form default to all three hosts. Stable consumers keep signed release artifact identities; nightly Windows builds an unpublished production-mode desktop package and labels it source-diagnostic.

## Record before checking

Each scenario uses `runScenario` and emits one raw JSONL record for every declared metric, plus observations, host/CPU/RAM, source, workload version/fingerprint, cache, throttle, process ownership, sample and plan/execution identity. Missing, nonfinite, duplicate or unexpected measurements fail. Failed and incomplete first attempts remain evidence. Never substitute zero for a missing observation.

The result writer preserves raw values and maxima in format 2. Comparison requires matching workload identity, host class, cache, throttle, units and approved limits. A new workload starts a new explicitly authorized version; unlike workloads cannot be presented as an improvement. Never use a median-only budget gate or repeat an unchanged failing measurement to obtain a pass.

Metric classifications are product requirement, regression guard, supporting diagnostic, or **pending guard** awaiting a human limit decision. The user approved the aligned timing and native-memory limits below on 2026-11-14 and delegated B4's foreground limits. These supersede the former hardware-specific startup exceptions. Stronger journeys do not inherit unrelated old first-card/root-visible limits. Unqualified observations never become a successful production gate.

## Approved acceptance limits

Timing and average-memory targets use strict **<**, including equality as a failure, on all three platforms. GB means decimal bytes. Renderer share guards retain inclusive **≤**. The executable definitions are [catalog limits](../../../packages/benchmarks/src/catalog/limits.ts) and [shared phase limits](../../../packages/benchmarks/src/budget-limits.ts).

| Scenario | Targets |
| --- | --- |
| B1 | Window <1,200ms; shell <3,000ms; usable <5,000ms; first interaction <1,200ms |
| B2 | Extensions ready <1,800ms from runtime start after a clean shutdown; usable <5,000ms; first interaction <250ms |
| B3 | Runtime attachment <1,800ms; usable <5,000ms; first interaction <250ms |
| B4 | Input/history/stream-to-paint <250ms; file <1,500ms; terminal <250ms; panel <500ms; project/session switch <2,000ms; longest stall <200ms; completion <10,000ms; cancellation <500ms |
| B5 | Average native memory <2.5GB on Linux, <2GB on macOS, <3GB on Windows; complete ten-minute coverage, no missing samples, maximum gap ≤1,000ms |
| B6 | Advisory targets for benchmark qualification: actionable/reopen <5,000ms, filter/page/move <250ms, longest stall <200ms. Correctness requires bounded query pages, at most 100 mounted rows and persisted edits. |
| B7 | Cold read <300ms; warm read <180ms; one-record edit <120ms; read during maintenance <120ms. Correct page contents, persisted edits and maintenance results remain required. |
| B8 | Recovery feedback <480ms; restored usable state <6,000ms; first action <300ms |
| B9 | Click to first painted typed text <1,000ms. Verify the new Markdown file contains the typed text after recording the timing. |

The user raised the Linux B5 average native-memory limit to 2.5GB on 2026-11-17. Earlier measurements retain their recorded limits and outcomes.

The user approved the original nine B6/B7 ceilings on 2026-11-17 in Planner decision `01a1e8d3-92c0-725d-8622-b831b57a51a7`. On 2026-11-19 the user selected milliseconds as the benchmark metric and made completed B6 timing misses advisory. B6 and B7 version 2 retain elapsed-time metrics and report storage counts and other supporting values as raw diagnostics. The former scan/write ceilings and count-based scan/write assertions are retired. B6 continues to require successful actions, complete measurements and passing correctness checks for benchmark qualification. Earlier failed or unqualified results retain their original limits and status.

B4's chosen limits bound immediate foreground feedback, allow file/tool initialization separately, and keep the ten-second completion target above the fixed six-second replay schedule without extending that schedule. Retained renderer guards are idle script ≤2% and task ≤5%, streaming script ≤85% and task ≤120%. The last task-share guard alone does not constrain responsiveness; paint and stall targets do.


CPU profiling, Electron traces and forced-GC heap belong in separately labelled temporary investigations outside discovery and acceptance. CDP renderer script/task counters are supporting main-thread shares, not whole-app CPU or responsiveness proof. B4 also retains the mandatory two-second settle and ten-second idle renderer guard. Never dilute a share by increasing its idle window.

## Run and review

`bun run verify:benchmarks` is the fast PR/queue check. Measured scenarios run in dedicated nightly/release/source qualification; editing a benchmark must not add it to PS-232's ten-minute gate.

For a first-attempt local investigation, `BENCHMARK_BASELINE=1` permits capture without pretending that pending human limit decisions are resolved. Such results are explicitly unqualified and cannot certify a production consumer. Use the registered CLI's prepare and sample commands, select a supported scenario ID, and retain all output. The [result reference](../../references/performance/0006-benchmark-results.md) describes identity and transport.

### New note

PS-309 records the user's authorization on 2026-11-27 for the Apple Silicon Chromium workload and its strict 1,000 ms ceiling. B9 runs on demand with a packaged dashboard and the Notes extension from the measured checkout. It seeds 100 Markdown notes in a disposable project and opens Notes in fresh Chromium. The timer starts when the New note button receives the click and stops after the typed text is visible in the focused editor. The sidebar can finish refreshing while the benchmark types. The test verifies the Markdown save after recording the timing.

```sh
sha=$(git rev-parse HEAD)
bun packages/benchmarks/src/cli.ts prepare --suites B9 --sha "$sha"
bun packages/benchmarks/src/cli.ts sample --suite B9 --sha "$sha" --out test-results/production-performance/B9-metrics.jsonl
```

Use `B9` and `darwin-arm64` to select this workload in the manual Benchmarks workflow. The release plan continues to select B1–B8.

## Desktop benchmarks

B1 is first on every desktop host, with a new home and no owned runtime. Native first-launch OS checks remain part of the measured launch; do not clear quarantine or prewarm the app. The direct-executable macOS activation helper follows [temporary ADR 0150](../../adrs/0150-temporary-macos-native-test-activation.md); it does not establish signed-install or M5 portability by itself.

Elapsed desktop launch and recovery times use a monotonic clock. B1 startup-window paint compares the Chromium and runner time origins across processes. A system clock adjustment between those origins can skew that one measurement.

B4 version 3 observes chat command chunks and direct session patches on the existing stream. It counts each replay prefix once, including updates already present in an initial snapshot. Redelivery of that prefix adds no sample. Paint observations use the visible conversation log after two animation frames.

B2/B3/B4/B5/B8 share the same 100-message/file/idle-terminal fixture. Restore and check actual conversation contents, file text and usable controls. B3 verifies attachment to the same runtime PID/instance. B8 separates feedback from usable recovery and verifies old-process termination. Repeated crashes and terminal/error screens remain functional tests.

## Native memory sampling procedure

The [numeric targets](../../guidance/0003-nonfunctional-requirements.md) apply to the three requested platforms without an M5 hardware condition. B1 must become fully usable in <5 seconds, and B5 average native memory must remain <2.5GB on Linux, <2GB on macOS or <3GB on Windows. Record actual CPU/cores/RAM and keep differing native memory semantics in separate series.

B5 workload version 3 retains the version 2 native budgets in [RB 14.A.3](../../requirement-book/book.json). It records physical footprint including compression on macOS, resident set bytes on Linux, and private committed bytes on Windows. These are separate platform series; they are not interchangeable physical-memory measurements. Older B5 physical-only results remain version 1 history.

Use `resident-average` and `resident-peak` to inspect summed resident bytes (working set on Windows) on all three platforms. A shared page can appear in several processes. Linux also records proportional set size (PSS) from [smaps_rollup](https://docs.kernel.org/filesystems/proc.html) in the raw memory observation. This apportions shared pages across mappings. If any process is inaccessible, the proportional average is unavailable. Neither diagnostic replaces a native limit.

B5 measures all owned desktop/runtime descendants, validates process generations, clips the time-weighted average to the measured interval and retains raw process readings. Each reading applies until the next timestamp. All averages and peaks use the same overlapping intervals. The one-second gap check includes intervals crossing either edge of the measurement window. Raw samples identify desktop and runtime root PIDs in that order. Missing native memory samples, incomplete cycles, sampling gaps over one second or an incomplete ten-minute window fail. RSS, JS heap and physical footprint including compression remain distinct. Do not force GC.

The user-approved timing and memory decisions do not turn earlier measurements into passing evidence. Preserve failed and unrun phases, incomplete samples and unresolved B6 paging guards in the ledger. Do not relax workloads or execution timeouts to meet a target.

B6 completes search, scrolling, move and reopen before evaluating scale guards. Its raw `finished` event lists missing metrics, failed limits and failed scale checks separately. When Planner returns an unbounded result, navigation is marked `unbounded-scroll`; the cursor guards still fail and the run remains unqualified. This allows a complete diagnostic result without treating already-loaded rows as a successful bounded page read. A broken action or missing measurement still fails execution.

B6 assertions have a 30-second execution allowance approved by the user so slow hosted observations can finish. The former five-second wait stopped all three hosted platforms before their first measurement. This allowance does not change performance limits, CPU throttling, fixture size or the workflow timeout.

## Keep a diagnostic only for unique evidence

Existing manual diagnostic tools may retain unique investigation evidence while their selected replacement is unqualified. They do not run in the frozen catalog or certify acceptance. Once a chosen scenario qualifies the same operation/data size/cache/correctness boundary, delete overlapping diagnostics, commands and documentation. Temporary profiling never becomes a new scheduled suite. The migration ledger records unresolved guards; similar names do not prove equivalent coverage.
