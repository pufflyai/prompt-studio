# Local data on SQLite with a minimal core

Proposed: 2026-12-10
Status: Accepted design; implementation is gated and incomplete.

## Decision

PS-1476 replaces local PGlite storage with `bun:sqlite`. The user approved the
Phase 0 decisions and the estimated 10,000–20,000 added lines for Phases 0–3 on
2026-12-10 (Planner decision `01a25f7e-731c-7e54-a851-2633e785a31e`). This ADR
records the architecture, not permission to release or convert existing homes.

Core follows the closed list in RB 1.A.3 and the public-interface boundary in
RB 1.A.4. A table belongs in the device database only when it serves those core
responsibilities and is device-local, contains security metadata, or bootstraps
the records engine. Other platform data becomes core-owned records; domain
workflows belong to their extensions.

Each home has one `app.db`, opened in the Bun runtime with WAL,
`synchronous=FULL`, foreign keys enabled, and one writer. The schema uses
`drizzle-orm/bun-sqlite`. Each project space has its own records file, described
in [ADR 0184](0184-records-on-items-per-space.md). A transaction never spans these
files. Ordered writes and restart repair cover project creation/deletion and
the publication of session history.

## Data ownership

`app.db` retains projects, workspaces, sessions, session queue entries, installed
extension sources, project extension instances, credential metadata, automation
token digests, notifications, and the local file index. It also holds generic
file projection metadata, device preferences, schedule cursors, and engine
metadata. The later `main` addition of device-local `session_submissions`
admission receipts brings this inventory from fourteen to fifteen tables.
Submission identity belongs to local session execution under RB 1.A.3; its
prompt and transcript bytes keep their existing file owners. Receipts leave
with their project. File projection content, transcripts, assets, and recovery snapshots
remain files. JSON values and merge metadata necessary to reconstruct records
are part of the records engine; they are not a cache of remote payloads.

Readable numbers, shared project information, resource Activity, preferences,
and personal history become core-owned items. Team preferences use the project
space; project-scoped personal preferences and history use the user's private
space. Global preferences stay device-local in `app.db device_preferences` for
this release, as decided on 2026-12-12. Account-wide preferences need a new storage
surface outside one stream per project space and are deferred to PS-1499. Device
preferences stay local. Saved views belong to the board's extension. Project
skills belong to `pstdio.skill-browser`, supplied through a public records-backed
skill contribution. Views, team preferences, and project skills start syncing.

A device has one user; several accounts on a device is an edge case. Sessions and
workspaces keep their original account ownership through sign-out, restart and
later local edits. The first authenticated sign-in adopts genuinely unclaimed
history, matching `claimLocalRecords`; no adoption screen or shared-machine
workflow is introduced. Existing claims never move to the next signed-in account.

The 1 MiB limit on collaborative text was rejected on 2026-12-20. The staged
engine stores document bodies and editing state in files beside the space database
as described in ADR 0184. Structured JSON keeps its 256 KiB limit (RB 7.A.12).
Each document remains one logical record.
Planner's release migration may add only its needed bounded, index-backed read
models, each checked with bug-class 6 `EXPLAIN QUERY PLAN` coverage (PS-1496).

`activity_events`, its write API, and session/workspace activity lists are
retired at the breaking API transition. Resource Activity stays. Session
lifecycle events use logs; the upgrade exports old activity rows into its backup.

## Secrets and automation

Secret bytes use `Bun.secrets`, isolated by persistent home identity. A startup
write/read/delete probe selects the keychain. Failed probes and unsigned
development homes use the existing mode-0600 file store, with a visible fallback
notice. Verified chunks support Windows credential size limits on every platform.
File secrets move only after verified keychain read-back. A copied home or backup
does not carry keychain credentials; missing credentials require signing in again.
Reconciliation is confined to this home's entries.

Automation runs live in a bounded in-memory registry (at most 1,000 terminal runs
or 24 hours). Commands receive a stable `ctx.run.id`; schedules receive
`ctx.schedule.occurrence`. Effects use derived IDs so callers can retry. During a
process lifetime, changed input for an existing key returns 409. After restart or
eviction, unknown runs return 404 `run_unknown`; queued work does not recover.
External effects can repeat and must be documented. Schedule cursors retain only
the latest occurrence per schedule and executing device.

## Staging and release

Phases 1–3 are disabled by default and opt in only on empty homes. Existing homes
must be refused by the experimental SQLite entry point. The current supported
runtime remains available until the upgrade and cutover exist. PGlite's remaining
openers are isolated in the temporary `pstdio-legacy-import` package during the
database port. The importer is not an alternate database for the new engine.

The later upgrade operates on a clone and verifies every table before switching.
Keep the complete original PGlite backup until the next breaking release. No
30-day automatic deletion is authorized. Importer removal follows the supported
upgrade window. No existing home is converted in Phases 0–3.

## Consequences

This removes a second local engine from the final runtime and reduces startup
work. The experimental database is synchronous; move it to a worker only if
measurement finds main-thread stalls above 16 ms. Measure open, query, disk and
memory costs on representative data; prototype measurements do not qualify a
release. Cross-platform keychain coverage and unchanged-or-better startup and
memory remain Phase 3 gates.

ADRs 0034, 0035, 0079, 0104 and 0168 still describe the supported runtime and its
upgrade input. Their supersession is staged with the corresponding implementation
and final deletion, not claimed by this design acceptance.
