# Device performance diagnostics

Status: Published in `@pstdio/sdk` 0.46 previews. The first-party Prompt Studio Performance Monitoring extension (`extensions/pstdio-performance`) is the reference consumer.

The device host owns monitoring state and collection. An extension uses `createWebviewClient(host).performance` from `@pstdio/sdk/extensions`. It does not access Electron, start process probes, or keep another enabled preference.

Declare `performance.read` to read state, a snapshot, or subscribe to snapshots. Declare `performance.control` to change monitoring or pause and resume an installed extension's views. The host additionally requires a local user interaction for controls. A runtime command cannot enable monitoring on another device.

On hosts with React Scan support, `state().renderOverlay` reports `{ supported, enabled, scope: "workbench" }`. Older hosts omit this field; absence means unsupported. A local interaction can call `setRenderOverlayEnabled(enabled)` or the public `performance.control` operation `{ operation: "set-render-overlay", enabled }`. This controls only the current window's workbench. It does not scan extension frames or other windows. Monitoring must be enabled. Releasing the last monitoring owner or disposing the window controller stops active scanning. Hiding the details popover does not stop it. Disconnecting its controlling view releases that view's overlay even when other monitoring readers remain.

Highlighting starts off after each reload. The host installs a small renderer hook before React and loads React Scan 0.5.3 only when a person requests highlighting. Turning it off releases the commit subscription, cancels drawing and removes the canvas. The hook stays installed and the browser caches the loaded module. Production builds can shorten component names. Render data stays inside the workbench window. [React Scan lifecycle](../../adrs/0157-temporary-react-scan-overlay-lifecycle.md)

`state()` returns the host kind and enabled state. `snapshot()` returns `null` while disabled. `subscribe(listener)` returns an asynchronous disposer. Concurrent consumers share the host's collector and polling; the bridge releases its listener on disconnect. Call the disposer when the view unmounts.

Use `await client.performance.retain()` to hold capture ownership while your monitoring view is loaded. It returns a disposer. In the Prompt Studio dashboard, the first retained capture turns monitoring on, so a loaded monitoring extension is the device opt-in. The desktop host counts monitoring owners across all projects, separately from passive renderer observers. Switching or closing one project cannot disable another project's monitoring view. Releasing the last monitoring owner restores the saved device choice without changing it. The host shares one capture across owners and releases ownership on disconnect. The host's own renderer observers also hold a passive owner for the window's lifetime; they do not keep monitoring enabled after the last monitoring view leaves when the saved choice is off.

`recordings()` explicitly exports the protected recording directory and bounded saved JSONL files, including after disable. Browser hosts return `null`. Read access never starts a recorder.

`setEnabled(boolean)` controls the existing device preference. `pauseExtension(installedExtensionId)` and `resumeExtension(installedExtensionId)` use the host's paused-view state, which the snapshot reports as `pausedExtensionIds`. They do not stop backend commands or sessions.

On `main`, API 0.4.2 adds `client.performance.query()` under `performance.read`. It returns the readonly retained snapshot of the same window controller and collector. Observe it with `useWebviewCommandQuery(query, useWebviewVisibility())`; hiding a view releases optional sampling observation. Accepted `null` means monitoring is off, while initial failure remains unread with an error and failed refresh retains accepted data. Capture ownership still uses `retain()`. Existing `snapshot()` and `subscribe()` stay supported. Publish the matching host and SDK before separately released consumers adopt `query()`.

## Developer settings

Register a normal `defineSettingsPanel` contribution with `slot: workbenchSlots.developerSettings`. Its referenced view appears as a device-local settings entry. Removing one contribution removes only that control. The host resolves this target explicitly and preserves existing global and project settings targets.

A webview settings control receives intrinsic content height. Its contribution does not own the surrounding settings panel's scrolling or geometry. Use the exported UI components and tokens for its content.

The released UI package includes the source example under `examples/performance`. The example uses public SDK/UI imports, declares permissions, and contributes a toggle without creating a second widget.

## Snapshot data

Version 2 extends the existing version-1 snapshot fields with `capture`. A capture identifies the host version, platform, start time, nominal interval, and bounded sample history. Each sample has a sequence number, timestamp, monotonic elapsed time, and actual interval. Missing coverage remains visible; it is not filled with zero values.

Process identity is PID plus process start identity. CPU is measured as a percentage of one core, and cumulative CPU time uses milliseconds. All new memory fields use bytes. Resident memory, macOS physical footprint (including compressed memory), Windows private commitment, JavaScript heap, and external memory have distinct meanings. Unsupported readings are `null`; shared resident memory must not be summed into an exact app total.

New hosts also supply an optional UTC process creation timestamp, `startedAt`. Older hosts omit it. The opaque `processStartId` remains the identity; do not replace it with a timestamp. A verified creation time within the capture allows cumulative CPU and native lifetime memory peaks to include startup before the first reading. Without that coverage, report CPU between readings and observed memory peaks explicitly.

The host measures backend response time outside the backend. A `reply` has a finite response time. A `timeout` reports its observed waiting interval and a null response time. Disconnected and unsupported readings are `unavailable`. Local process measurements describe only the local runtime. These fields report symptoms and do not infer their cause.

See the [Developer tools guide](../../guides/0003-developer-tools.md) for recording bounds and lifecycle behavior.

## Current limits

These are gaps in the published API, not choices of the Performance Monitoring extension:

- A status bar item cannot follow the monitoring state. Keep a status webview's content non-empty: a zero-width cross-origin frame is never laid out again, so it cannot report a new width. The Performance Monitoring meter shows an **Off** state instead of disappearing.
- An extension cannot open its own status popover from a command, and its commands run in the runtime, which cannot read device measurements. Device actions such as copying a snapshot belong in the extension's views.
- `extensionFrames` identify an extension only by its install id and webview id. Consumers cannot show the extension's display name.
- Extension contributions load with a project. With no project open, no extension control or meter exists, although the device switch may still be on.


## Backend operation instrumentation

The host publishes bounded operation metadata to the process-local Node `diagnostics_channel` named `pstdio.diagnostics.operation` while it has subscribers. Extension backends run in their own workers, which do not see this channel. A first-party monitoring extension collects these events, together with a profile of the API process, through [`ctx.diagnostics.capture`](0003-command-and-process-api.md#host-diagnostics). The capture subscribes only while it runs. Opening a monitoring view does not subscribe. These backend events are separate from the device snapshot and its sanitized recordings.

The event has `kind`, `startedAt` in UTC, and `durationMs`. Host database events also have `id`, optional `parentId`, an optional `origin` with `kind`, `name`, `id` and `projectId`, and a bounded `caller` stack. Command origins identify the canonical command, request origins use the matched route pattern, and instrumented background owners use a static task name. Capture the origin before asynchronous queueing so concurrent callers retain their own identity.

- `database.query` includes a SHA-256 `queryHash`, a statement kind such as `SELECT`, result `rows`, and `failed`. Its duration includes queueing. SQL text and parameters are excluded.
- `database.execute` includes protocol-result `bytes` and `failed`. Its `parentId` links engine work to its enclosing query when the query API supplies that context.
- `chat.encode` includes a stable `id`, a `complete` flag, `sessionId`, `revision`, `logicalBytes`, `wireBytes`, `fragments` and `failed`. Its duration measures the chat-event generator's synchronous work. It excludes awaited transport delivery. Cumulative progress is emitted before every fragment yield, and the final update marks completion or failure. Retain the latest update per ID to include encoding work still awaiting delivery. Conversation contents are excluded.

Subscribers must bound their own retention and handle malformed events without throwing. Host captures retain the latest 60 seconds subject to a 1,000-event and 512 KiB limit and export the dropped-event count. Raw backend evidence can include source paths and runtime identifiers and stays in its protected local capture store. See the [armed recording commands](../../../extensions/pstdio-performance/README.md#for-agents) for collecting and exporting a spike.


## Webview opening in Electron

PS-1478 adds `packages/e2e/src/perf/webview-opening.diagnostic.ts` for typical
24-row views and a synthetic 5,000-row view with a fixed 200-module, 5.4 MB payload.
It uses the actual production Electron app and matching sidecar. From a built
package, run `bun packages/e2e/src/perf/run-webview-opening.ts`. On a developer's
Mac, run it through CI rather than opening native windows in the active desktop.

The Test and Build dispatch inputs `webview_opening=true` and
`webview_opening_base=<revision>` run the same diagnostic against baseline and
candidate builds. Set `webview_opening_base` to an empty string after a complete
baseline has been recorded to run only the repaired candidate; retain the earlier
baseline revision and evidence. Baseline mode records over-budget observations
without qualifying the revision. Candidate and nightly production desktop performance
runs fail if useful paint exceeds 500 ms in any scenario, or fresh data after a
reload exceeds 500 ms. Freshness uses the backend's returned timestamp, so a
cached result cannot satisfy the fresh-data measurement. Each run preserves
`test-results/webview-opening/results.json`, including the exact revision.

The isolated persistent profile installs the normal defaults plus Planner, Notes,
Artifacts, Canvas, GitHub and Performance alongside both synthetic views. It uses
real PGlite startup and installed-source preparation paths across restarts.
`startup-and-prewarm.json` records actual startup/preparation timings and worker
RSS observations. Uploads include only these result files and failure screenshots
or visible text; runtime homes, credentials and browser profiles stay private.
Results from this representative profile do not qualify every user home or
substitute for missing Electron observations.

*Updated at: 2026-12-10*
