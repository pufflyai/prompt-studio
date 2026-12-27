# Workspace Diff Presentation

The Workspaces extension composes the shared native file renderer and public diff viewer. Core retains workspace identity, lifecycle, scoped file/Git services, permissions, terminal execution and sync.

## Scope

Covers the workspace screen and diff summary badges:

- Page: the resource page declared by the ordinary `pstdio.workspaces` extension; ticket navigation supplies context without owning its route.
- Diff source: `GET /v1/workspaces/:id/diff-files` plus on-demand `GET /v1/workspaces/:id/diff-file`; both accept `mode=current|fork_point`
- File source: workspace file, directory, and entry endpoints under `GET`, `POST`, `PUT`, `PATCH`, and `DELETE`
- Renderers: workspace-owned `Files` and `Changes` Main sub-panels

## Where Users See Diffs

### 1) Ticket board cards (summary only)

Each ticket card resolves its latest attempt and shows addition/deletion totals inside the workspace badge. Clicking the workspace badge opens the workspace page for that attempt.

### 2) Ticket details header button (summary only)

Shows attempt count and latest diff totals. Clicking opens the latest workspace when attempts exist.

### 3) Workspace Main Panel (`Files` + `Changes`)

The workspace stays the selected resource. The Main Panel has two resource-owned sub-panels:

Files and Changes are auxiliary slots of the workspace page. Closing either keeps the workspace
route and the other panel open. Closing both shows an empty state with Add panel available to
reopen either view. The workspace page declares its routed resource separately and uses `main: { kind: "panels", empty }`. Closing all Main panels shows the empty view while retaining the workspace route.

- `Files` — a searchable file tree in the left Panel menu and a shared file renderer in the body
- `Changes` — changed-file metadata and an on-demand diff body

Native tree views size to the host viewport and own their scrolling. Their virtual list spacer must not expand the outer region; only rows near the visible viewport mount, including when a large folder is expanded.

The native file renderer uses the scoped workspace read and shared Monaco editor for text. Known image and binary paths keep their lightweight previews. The selected document is declared by `workspaceFilePath`; it stays separate from workspace resource identity.

`Files` is active on the first visit. Opening Files does not calculate diffs or Git badges. `Changes` calculates diffs when selected. Resource-owned layout state restores the last valid sub-panel and Files menu state on later visits. File selection uses `workspaceView: "files"` and `workspaceFilePath` metadata on the same workspace resource URI.

### 4) Workspaces list

The extension's native resource list groups workspace rows by device. Compact removes grouping. A workspace's latest 100 sessions are in its Related resources. A read-only workspace also offers its full session history. Related ticket chips use scoped, paginated resource links. Browsing this list does not calculate Git diffs. The Workspaces title and sidebar menus open the existing creation dialog. The local device header also offers creation. Capacity controls and device-details entry points are omitted.

Workspace resources keep their host-owned kind and provider capabilities. The project folder opens the separate Files page, without Changes. Foreign workspaces open session history. Bare workspace links use the project’s configured opener. Workspaces owns its page and command references and chooses the destination from workspace capabilities. The alpha API removes the old host page aliases.

## End-to-End Flow

```mermaid
sequenceDiagram
  participant User
  participant Dashboard
  participant API as pst-api
  participant Git as pst-wt (git)

  User->>Dashboard: Open Changes
  Dashboard->>API: GET /v1/workspaces/:id/diff-files?mode=fork_point
  API->>Git: Resolve base via reflog fork point (preferred) or merge-base fallback
  API->>Git: Collect changed-file metadata and line counts
  API-->>Dashboard: { files, totals } without file bodies
  Dashboard-->>User: File tree and collapsed summary cards
  User->>Dashboard: Select or expand a file
  Dashboard->>API: GET /v1/workspaces/:id/diff-file?mode=fork_point&path=...
  API->>Git: Load that file's old/new content
  API-->>Dashboard: Single file diff body
  Dashboard-->>User: Inline Monaco diff for the selected file
```

The Files flow uses the same workspace resource:

1. `GET /v1/workspaces/:id/files` lists direct children or bounded search results.
2. `GET /v1/workspaces/:id/file?path=...` returns text, an image preview or read-only MP4 metadata. MP4 responses omit both `content` and `data_url`.
3. Editable text opens in Monaco. Opening does not format, change, or save the file.
4. Edits remain in the open editor until the user presses Command-S or Control-S. A dot beside the path marks unsaved edits. `PUT /v1/workspaces/:id/file?path=...` replaces an existing UTF-8 text file only on explicit save. Save before switching files or reloading; unsaved edits are not retained across those actions.
5. `POST /v1/workspaces/:id/file?path=...` creates a file under an existing directory.
6. `POST /v1/workspaces/:id/directory?path=...` creates a directory under an existing directory.
7. `PATCH /v1/workspaces/:id/entry?path=...` moves a file without replacing an existing destination.
8. `DELETE /v1/workspaces/:id/entry?path=...` deletes a file or directory after confirmation.
9. A successful mutation invalidates file-list, selected-file, diff-files, diff-file, and diff-summary queries.

`GET /v1/workspaces/:id/media?path=...` streams an MP4 under the same workspace read checks. The response includes `video/mp4`, `Accept-Ranges: bytes` and the response length. A single byte range returns 206 and `Content-Range`. An invalid or unsatisfiable range returns 416 with `bytes */<size>`. Without a range the response streams the file with status 200. Remote reads use device commands of at most 256 KiB each. Playback shares a device budget of 40 relay messages per second, with a burst of 64. High-bitrate videos may buffer. The 1 MiB text and image limit stays unchanged.

Native video elements cannot attach bearer headers. On authenticated runtimes, the dashboard sends an authenticated POST to the same media route and receives a random grant for that workspace and path. The player uses `GET /v1/workspace-media?grant=...`. Each request rechecks workspace access. Grants expire after two hours or when evicted from the runtime’s 256-entry cache. Select Retry in the player to request a fresh grant.

Workspace file paths are POSIX-style paths relative to the trusted workspace file root. A worktree workspace uses `workspace.root_path`. The default folder workspace uses its recorded `root_path`. The shared mount rejects absolute, drive-letter, UNC, traversal, separator-confusion, null-byte, and symlink-escape paths. It skips `.git`, limits reads and writes to 1 MiB, and requires the parent directory to exist before creating an entry.

## Backend Diff Generation

### Endpoint

The workspace page uses metadata-first endpoints in `pst-api`:

- `GET /v1/workspaces/:id/diff-files` — changed-file metadata, counts, and totals without file bodies
- `GET /v1/workspaces/:id/diff-file?path=...` — old/new content for one requested file

`GET /v1/workspaces/:id/diff` remains available when callers need the complete diff response in one request.

### Validation

1. Resolve workspace by id
2. Require a ready provider with the diff capability and a linked file root
3. Resolve the comparison base from the requested mode

Returns typed errors (400/404) on failure.

### Diff Calculation

The API defaults to `current`, which compares working files with `HEAD`. A worktree's dashboard view requests `fork_point` to include the attempt's committed changes. The API resolves the base, then delegates Git diff work to `pst-wt`:

1. **Resolve base commit** (`resolve-base.ts`): prefer the reflog fork point (the commit the worktree branch was created from), falling back to `merge-base HEAD main/master`, then the repo root commit.
2. **Discover changed files**: union of `git diff --name-status <base> HEAD` (committed), `git diff --name-status HEAD` (uncommitted), and `git ls-files --others --exclude-standard` (untracked).
3. **Full diff**: fetch old/new content and numstat per file. **Summary**: aggregate numstat totals without reading file content.

In `fork_point` mode, the user sees both committed and uncommitted changes since the branch's base.

### Response Shape (workspace file metadata)

- `workspace_id` — the host workspace identifier
- `base_ref` / `head_ref` — labels for the comparison base and current branch
- `files` — per-file diff objects with path, change type, additions, and deletions; content fields are omitted until requested
- `totals` — additions, deletions, file count

### Response Shape (single file body)

- `filePath` — requested path
- `change` — added, deleted, modified, renamed, copied, or permissionChange
- `oldPath` / `newPath` — optional resolved diff paths
- `oldContent` / `newContent` — file content for inline rendering
- `additions` / `deletions` — line counts for the file

### Response Shape (summary)

A lightweight `GET /v1/workspaces/:id/diff-summary` endpoint returns totals only — no file content:

- `workspace_id` — the host workspace identifier
- `additions` — total added lines
- `deletions` — total removed lines
- `file_count` — number of changed files

Used by ticket board cards and the ticket details header to avoid fetching full file diffs.

## Frontend Rendering Pipeline

### Fetching

- **Board cards and ticket header**: use the lightweight diff-summary endpoint. Queries are enabled when the workspace is ready and its provider supports diffs. Session terminal status is not the query gate.
- **Workspace Diffs sub-panel**: fetches changed-file metadata first. It requests a body only for the selected summary file. A normal expanded but unselected card does not issue a body request.
- **Workspace Files sub-panel**: fetches tree entries on demand. Search is bounded and server-backed. The selected file has its own query.
- Refetches on window focus

### Type Mapping

API file diff objects are transformed into UI diff types. Rename paths fall back to the primary file path when absent.

### Panel Layout

- `Files` and `Diffs` are sub-panels owned by the workspace Main location.
- The Files left Panel menu hosts the searchable workspace tree.
- The Files body uses the shared workbench file renderer.
- Markdown, plain text, extensionless files, and code use Monaco when the workspace contribution marks them as editable text.
- Supported images use the shared read-only image preview. MP4 files open in the read-only player with native controls and Loop.
- No selection, unsupported files, oversized files, and API errors show deliberate states instead of blank editors.
- The default folder workspace supports Files through its `root_path`. It does not advertise Git diff.
- The Sidenav continues to show workspace sessions. Files and Diffs are not duplicated there.

### File Cards

One card per changed file:

- **Modified/Added**: normal file path in header
- **Deleted**: struck-through file path
- **Renamed**: old path arrow new path
- Addition/deletion counts shown as a badge
- Body renders a read-only inline diff after the selected file body is loaded
- Diffs over the large-file threshold show `Large diffs are hidden by default` until explicitly loaded

## Artifact Source Of Truth

Ticket attachments are planner-owned. Agents publish validation, review, test and implementation evidence to the ticket’s Activity feed.
The dashboard loads planner ticket file metadata/content through planner
commands and should not treat ticket folders as the source of truth for result
artifacts.

When planner file metadata changes, the ticket detail surface refreshes the
planner file query so re-saved artifact content updates in place.

## Artifact Persistence Flow

`pst pstdio.planner save-ticket --id <ticket>` uploads planning/support files from:

- `.pstdio/extension-storage/pstdio.planner/tickets/<ticket>/files/` as regular ticket attachments

`pst resources activity publish` attaches evidence to an Activity entry on the resource.

## Errors and Empty States

### API errors

- 404 — workspace not found
- 400 — a workspace does not support diff or its Git provider reference is unavailable
- File requests return 404 when no trusted workspace file root can be resolved
- 500 — git diff failure

### UI behavior

- No workspace selected: diff query disabled
- No files: panel shows an empty state
- Ticket Activity remains available when the workspace has no changed files.

## Verification

1. Open a worktree workspace and confirm `Files` and `Changes` are present with Files active and no diff requests from Files.
2. Open Files, search for an unchanged markdown or extensionless text file, and confirm it opens in Monaco.
3. Confirm opening the file does not issue a write.
4. Edit a file and confirm the unsaved dot appears without a write. Press Command-S or Control-S and confirm one write and the dot clearing. Open Changes and confirm the saved body appears.
5. Confirm the initial Diffs load calls `/diff-files` once and calls `/diff-file` only for the selected file.
6. Confirm a supported image uses the shared preview.
7. Open the default folder workspace and confirm Files browses and edits its exact folder through Monaco.
8. Confirm unsafe paths return `400` and a workspace without file capability gets a clear Files error.
