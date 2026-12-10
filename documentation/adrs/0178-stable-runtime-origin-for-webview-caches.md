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
