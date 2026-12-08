# Project extension runtime snapshots

One catalog is the source of loaded extension runtime state for each project. It keeps source loading, normalization, diagnostics, and executable handlers aligned across every consumer.

## Snapshot contents

The [snapshot contract](../../../packages/pstdio-api/src/features/extensions/project-extension-runtime-snapshot.ts) contains:

- A process-wide monotonic publication `generation`.
- The selected project's identity.
- Enabled installed-source records.
- The normalized extension runtime.
- A `stale` marker when a whole replacement load failed and the previous healthy snapshot remains available.

Catalog-owned levels are frozen after publication. Nested loader and database records keep their own mutation rules. Generation changes only when a snapshot publishes; it is not a stored product version or a new identifier for every read.

## Source and project caches

The [source cache](../../../packages/pstdio-api/src/features/extensions/project-extension-runtime-sources.ts) shares one import promise per canonical source path/version. Canonicalization handles the same installed source reached through a symlink or a watcher path.

The accepted immutable revision supplies that version on a warm read. A background inspection does not replace it. Explicit adoption changes the accepted identity, including asset-only changes, before invalidating the project snapshot. Prepared candidates used for resource-prefix validation share their import with later activation without publishing them early.

The project catalog resolves enablement/settings and normalizes those sources into one runtime. Concurrent reads join the same load. A read returns a snapshot that reflects every invalidation made before the read started. An invalidation that can change contributions discards the load in flight, so that load cannot publish after a newer request. A `webviews_built` invalidation only marks the snapshot for refresh: the load in flight still publishes for the reads already waiting on it, and the next read loads again and rechecks the source. Otherwise builds that finish one after another during project setup would discard every load until the last build ended. Command volume on unchanged sources must not grow imported module identities.

Project command execution, metadata, settings, templates, scheduler, and harness consumers read this catalog. A project harness registry keys its cache by snapshot identity. Host-wide harness discovery is a separate scope.

[Runtime preparation](../../../packages/pstdio-api/src/features/extensions/project-runtime-preparation.ts) resolves sources and migrations before the catalog installs indexes and publishes the generation. The read of a published snapshot is side-effect-free. When it cannot serve a current generation, callers join readiness to prepare one. The explicit project-open step still sends its notification once per project after setup. An early lookup can prepare a generation without sending that notification.

## Invalidation reasons

| Reason | Meaning |
| --- | --- |
| `source_changed` | Explicitly refreshed or adopted source contributions changed. |
| `webviews_built` | Built asset URLs or build diagnostics changed. |
| `enablement_changed` | The project's selected extension instances changed. |
| `project_workspace_changed` | Workspace context used by the project changed. |
| `runtime_refresh` | An explicit runtime refresh requires a new read. |

Source edits watched outside the development adoption loop rebuild webviews; they do not automatically adopt new contributions. See [installed runtime ownership](0010-extensions-runtime.md).

## Failures and replacement

A rejected source import must not poison the source cache permanently; a subsequent read can retry. Diagnostics retain source identity so failures can be attributed to an installed package.

A whole-project load failure can retain the previous healthy snapshot with an explicit stale diagnostic in workbench metadata and command lists. After an enablement change, the fallback requires proof that each source in that snapshot is still enabled.

Commands, events, schedules, validators, and provider callbacks hold their admitted generation while they use it. When index definitions change, readiness waits for finite work and retires open command streams before installing the candidate. A candidate invalidated during the index transaction is discarded and the previous index definitions are restored before that generation can be used again. Existing finite invocations can finish, and any newly invoked handler must still be enabled. A view asset rebuild can publish without waiting for unrelated work when index definitions stay the same.

Background catalog installations run in the installation service's own async context. They do not inherit the selecting command's admitted snapshot: provisioning must read the runtime containing the newly enabled tool before the job completes. The selecting command keeps its existing snapshot until its invocation settles.

Atomic install replacement briefly removes a source directory. While the source is still enabled, the source cache can retain its last healthy value through that replacement gap to avoid tearing down all of its views. Uninstall removes enablement and does not use this exception to keep contributions alive.

## Verification

Validate stable snapshot identity under repeated reads, shared imports under concurrent reads, targeted invalidation, in-flight stale-load rejection, webview builds that keep the in-flight load, source replacement, broken packages, disable/uninstall, and project separation. Check command execution and metadata from the same snapshot.

See the [requirements · RB 6.A.1](../../requirement-book/book.json) and the catalog tests beside [the runtime implementation](../../../packages/pstdio-api/src/features/extensions).
