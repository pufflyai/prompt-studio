# Benchmark results

The [benchmark catalog](../../../packages/benchmarks/src/catalog/scenarios.ts), revision 1, contains critical release scenarios B1–B8 and the on-demand Notes benchmark B9. See [workload guidance](../../guides/development/0016-writing-benchmarks.md) and the [migration ledger](0009-frozen-workload-ledger.md). Results from the retired benchmark families use different workloads.

## Execution and ownership

[suites.ts](../../../packages/benchmarks/src/suites.ts) maps each scenario to one program. Nightly and stable validation run B1–B8 on Linux x64, Apple Silicon Mac and Windows x64. B9 runs on demand on Apple Silicon Mac. The [Benchmarks workflow](../../../.github/workflows/benchmarks.yml) can collect one first attempt per selected commit/scenario/platform. Desktop release consumers retain actual signed artifacts. Source-built comparisons cannot certify published artifacts.

PR and queue run only catalog verification. Editing a benchmark does not schedule its measurements in the ten-minute gate. Temporary profiling stays outside discovery and these workflows. CI never repeats a scenario to obtain a passing result.

## Raw evidence

`test-results/production-performance/<scenario>.jsonl` contains started, observation, metric and finished/failed records. Each has source SHA, catalog digest/revision, scenario version and fixture fingerprint, actual platform/CPU/cores/RAM and B5 native-memory meaning, cache and throttle, sample and plan/run/execution identity. Artifact hashes and owned process details are observations. The manifest declares exact metric IDs and units.

A consumer checks identity again after transport. Missing, duplicate, extra, nonfinite, stale, dirty-source or incomplete measurements fail. Unresolved limits cannot read as green. Qualification does not require a separate 10-core/32 GiB M5 run; actual host identity remains mandatory. Raw budget outcomes are retained before failure. A baseline capture is labelled unqualified even if all observed values happen to be low.

## Aggregate result format 2

The comparison runner also writes `<sha>-<platform>.json`, with `format: 2`, commit, platform, runner, start/end times, suite metadata and metrics. Each metric includes `suite`, `metric`, `label`, `unit`, optional approved `budget`, `identity`, every raw `values` observation and `maximum`. There is exactly one observation for a metric per sample; duplicate observations are an error. No within-sample median reduction is performed.

Units are `ms`, `bytes`, `share`, `percent` and `count`. Missing measurements never become zero. B5 version 3 adds a time-weighted `resident-average` alongside native average/peak, resident peak and JS heap. The common resident series sums process RSS (working sets on Windows), including repeated mappings. The Linux raw observation also gives `proportionalAverageBytes` when every process has PSS coverage. Treat the two diagnostics separately from the native budget. Version 2 lacks the resident average and retains its original results. Native memory means macOS physical footprint, Linux resident set or Windows private committed bytes, identified by `memoryMetric`; their numeric values are not interchangeable. The user-approved strict native-average limits are <2.5GB on Linux, <2GB on macOS and <3GB on Windows. Version 1 physical-only B5 results remain history. Lower values alone do not establish correctness or responsiveness.

The raw evidence must match its source catalog digest. Comparisons require equal scenario/workload version and fixture fingerprint, platform/host class, RAM/cores, cache, throttle, units and approved limit. Product code changes may share a workload series. Semantic workload changes start a newly authorized version. Format-1 results remain historical.

## Review and qualification

A human instruction identifies each authorized semantic change. Label benchmark PRs `benchmark`. Under [004.1.11](../../guidance/0004-ci.md#1-finishing-a-pull-request), only new benchmarks and budget changes require human review and merge. The source digest checks consistency with the lock; updating the lock is not human authorization. See [human authorization](../../guides/development/0016-writing-benchmarks.md#human-authorization).

On 2026-11-14 the user approved aligned B1/B2/B3/B7/B8 timing targets and B5 native-memory targets, and authorized reasonable B4 limits. See the [approved limits](../../guides/development/0016-writing-benchmarks.md#approved-acceptance-limits). The nine missing B6 timing/scan/write and B7 scan ceilings were approved on 2026-11-17; see the approved limits above. Earlier results retain their original pending ceilings and unqualified status. Existing approved guards remain binding for their matching workloads or explicitly unresolved in the ledger. PS-96 failures are not repaired by retirement. This candidate remains unqualified because of measured failures, incomplete phases and pending limits; optional M5 reference evidence is not a blocker.
