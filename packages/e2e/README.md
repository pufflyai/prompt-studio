# Browser tests

Run the dashboard suite with `bun run --cwd packages/e2e test:ui`.

For the experimental SQLite host, set `E2E_SQLITE=1`. The runner creates a separate
`sqlite-home` below the isolated test directory. For example, the panel fixture
uses the Records API and requires the SQLite host.

```sh
CI_PRIORITY=P2 E2E_SQLITE=1 bun run --cwd packages/e2e test:ui -- src/ui/page-panel-views.p2.spec.ts
```

`src/ui-server.ts` owns the dashboard suite's origin. Playwright derives its server binding,
health check, browser URL, and terminal allowlist from that value. The runner supplies the
free port through `E2E_API_PORT`.

Use relative URLs with Playwright's `request` fixture. When a helper needs an absolute URL,
import `uiOrigin` from `src/ui-server.ts`. Do not rebuild the host or port in a dashboard spec
or helper. Change the shared origin when the test server address needs to change.
`bun run verify:boundaries`, included in CI and `bun run validate`, rejects copied loopback
hosts and server port environment reads in dashboard and Vite terminal configs, specs, and helpers.

The Vite terminal suite starts separate API, development, and preview servers. Their origins
are defined in `src/vite-terminal-servers.ts` and shared by its configuration and tests.

## Performance suite

Follow [Write a benchmark](../../documentation/guides/development/0016-writing-benchmarks.md) for the shared naming, runner, helpers and strictly-below budget rule.

Run the frontend performance suite with `bun run --cwd packages/e2e perf:frontend`. The script
builds the dashboard and its dependencies, then starts the same isolated `pst serve` server
as the dashboard suite. `src/serve-web-server.ts` defines that server for both configurations.
Use `perf:frontend:trace` to record Playwright traces.

Each spec in `src/perf` executes once under 4x CPU throttling. Set `CPU_THROTTLE`
to change the rate for a local investigation; CI keeps its fixed throttle and workload. The page
stamps both the input event and the settled state, so Playwright waits never add to a sample.
Reports list every sample with its median and range, and the budget applies to the slowest
sample.
