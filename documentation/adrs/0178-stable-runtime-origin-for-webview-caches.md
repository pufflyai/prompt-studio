# Stable runtime origins for webview caches

Proposed: 2026-12-10

Status: Accepted for PS-1478; validation and independent security review remain required.

## Decision

Browser IndexedDB and compiled-code caches belong to an exact origin, including
its port. Desktop's previous unconditional random port prevented all webview
caches from surviving a runtime restart, even with stable asset paths.

An owned runtime started with automatic port selection first tries its last
successfully published port. The preference lives beside its runtime descriptor
and survives cleanup of that descriptor. Only successful publication updates it.
An occupied or unavailable preferred port falls back to a newly allocated port;
startup must remain available. Explicitly requested ports retain their semantics.
The preference is never ownership proof or authentication authority (RB 11.A.1).

Within that origin, the browser keeps a random presentation-cache identity across
runtime credential rotations. Browser sign-out clears it. Cache keys also separate
accounts, projects, resources and immutable webview revisions. Cached values remain
display hints; all live operations retain runtime authentication and bridge checks.

## Consequences

Content-hashed dashboard JavaScript and CSS assets are immutable too. Mutable
HTML and unversioned files retain their normal freshness checks. This lets the
parent renderer reuse its compiled code as well as the guest frame.

Electron uses the persistent `persist:pstdio-workbench` partition so HTTP/V8 and
IndexedDB bytes survive app quit. Origin-scoped browser credentials remain subject
to the per-process invalidation in ADR 0057. The replacement runtime still supplies
a fresh login link; cached values never authenticate that runtime.

A validated current workbench renderer can reveal useful cached presentation while
its owned runtime is starting. This only reveals the view: lifecycle state,
readiness promises and authenticated command checks remain unchanged. The IPC
rejects child/stale web contents, and an aborted preparation or recovery prevents a
late reveal. Recovery and quit retain their native lifecycle surfaces.

Normal restarts retain HTTP/V8 and IndexedDB caches. A port collision gives a cold
cache in the replacement origin. An unrelated local process binding an unused port
still receives no browser bearer token automatically. Cached asset capabilities
remain narrow read-only credentials, under ADR 0008.

## Unattended macOS qualification

The unsigned packaged Electron diagnostic uses `--use-mock-keychain` on macOS,
identically for its baseline, candidate and every restart. A persistent partition
initializes Chromium's cookie encryption even though this workload keeps its
runtime credential in origin-scoped browser storage. An unsigned app can otherwise
wait for a native Keychain permission prompt. Electron uses the same test-only
switch for its [raw-spawn tests](https://github.com/electron/electron/pull/53790).
Playwright's Electron launcher already supplies it to the native functional tests.

This controls the unattended test environment; production launch settings and the
cookie-encryption fuse remain unchanged. The diagnostic retains its persistent
partition, fresh profile, payload, rows, scenarios and timing limits. Its results
qualify display-cache behavior, not real Keychain access or application signing.
Replace this test-only backend when the runner provides an isolated, unattended
Keychain for a consistently signed candidate. Earlier setup failures remain failed
observations; the switch alone does not establish their cause or qualify a result.
