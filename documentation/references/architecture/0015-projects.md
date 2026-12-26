# Projects and workspaces

A project owns tools, settings, and saved data. A workspace identifies where work happens. A session runs in a workspace.

For the user view, see [Projects and workspaces](../../guides/concepts/0001-projects-and-workspaces.md).

A project has one default workspace in each local runtime. That relationship owns the project's home location in that environment. Projects do not store another path or link a list of repositories. Workspace records store a local `root_path` or a remote provider reference.

## Workbench and environment identity

The existing project ID is the stable workbench ID used by the synchronization contract. There is no second shared identity. A runtime's local database owns one persistent `environmentId`, stored in `local_environment`. Restarting the runtime keeps it. A separately initialized runtime gets a different identity. The process `instanceId` and authentication tokens can change on restart; they are not environment identities.

`GET /v1/environment` returns this identity. `PUT /v1/projects/{id}/environment-binding` binds a known workbench ID to an existing local folder. Its body contains `environmentId`, `name`, and `initial_workspace` using `pstdio.root`. The expected environment must match this runtime. An existing workbench or folder binding cannot be replaced. Repeating the same binding keeps its workspace ID. Existing project creation, discovery, and initial-workspace APIs remain supported.

The CLI exposes `pst projects environment` and `pst projects bind <id> --environment <environment-id> --name <name> --path <folder>`. The SDK provides `client.runtime.environment()`, `client.projects.bindEnvironment(id, input)`, and `client.runtime.resolveTarget({ environmentId, workbenchId, workspaceId })`. Target resolution requires all three identities and never substitutes a default workspace.

Binding creates local metadata. It does not connect to a relay, prove account ownership, or grant hosted access. Caller-supplied account IDs are not accepted as authorization. Relay replication is a separate, opt-in runtime connection that uses finite access from the account manager; see [synchronization contracts](0026-synchronization-contracts.md#ownership). Local-only projects and bindings to a shared identity can coexist without changing each other's state or config.

Each environment owns its workspaces, folders, sessions, processes, terminals, credentials, caches, and development overrides. Those rows stay in its local database. Two runtimes can bind the same project ID to different folders and workspace IDs. See [local and remote ownership](0012-local-and-remote.md) and the [relay ownership boundary](0026-synchronization-contracts.md#ownership).

## Open a folder

Choose or create one folder to open a local project. A folder belongs to at most one active workspace on a host, and the database enforces this. The host resolves symlinks and opens the project that already owns the canonical folder, including when the folder is one of its worktrees. A child folder is a distinct project selection, even inside a Git repository. The folder name supplies the initial project name, including numeric and Unicode names. Project settings can rename it.

`POST /v1/projects` takes an optional name and one `initial_workspace` with `provider_id` and `params`. Local onboarding uses `pstdio.root` and `{ "path": "/chosen/folder" }`. The server owns default extension setup, config files, and workspace provisioning. Missing agents do not block opening a project. Failed setup stays unavailable and reopening the same folder retries the same project and workspace.

The first folder-project request prepares shared default extensions before inserting its project row. Concurrent first requests join the default installation queue, so another project cannot discover a partial install. Later projects discover the installed tools without reinstalling defaults the user removed. A new project enables only the configured defaults and host-required extensions. Other installed extensions are attached disabled, so tools chosen for one project do not turn on in the next. Preparation warnings remain attached to the initial workspace's setup error and can be retried on the same project.

The create response sets `created: true` when the request created the project, and `created: false` when it reopened the folder's existing project. The dashboard offers [extension setup views](../extensions/0004-contribution-api.md#project-setup-views-api-031-on-main) only for created projects.

`POST /v1/projects/{id}/retry-setup` retries setup for an existing local or remote project. It returns the default workspace, including any remaining `setup_error` or provider failure. Retries keep the project, workspace, provider reference, and pending provider operation. A remote resource that already exists is resolved, not created again.

The folder picker starts at the host's home directory. It supports hidden folders, a typed path, parent navigation, selecting the current folder, and creating one child folder. Cancelling the picker leaves a newly created folder in place.

## Workspace targets

The default folder workspace supports files. Sessions reuse it and share its files. It does not provide diff, merge, rebase, or isolation. Choosing a root sets the file browser root and working directory; it does not sandbox an agent process.

Providers declare their parameters and capabilities. `pstdio.worktree` creates an isolated Git branch when the selected folder belongs to a repository with a usable base commit. For a Git subfolder, the provider creates a repository worktree and uses the matching subfolder as `root_path`. A missing subfolder at the chosen revision fails and cleans up that worktree. Files remain scoped to the folder; Git review and merge cover every affected repository path.

Remote providers own their source and environment. They keep provider references rather than local paths. A remote target never falls back to the project folder. Creating one does not upload or synchronize local files. A remote project never gets a local folder: a folder workspace request returns its remote default workspace.

`GET /v1/projects/{id}/workspace-providers/query` lists providers that can create additional workspaces. The already-open project workspace is listed separately. Plain folders have no creation choices unless an extension supplies a provider. Git creation appears only with a usable commit; cloud providers do not require a local folder or Git source.

`POST /v1/workspaces` accepts `project_id`, `provider_id`, provider `params`, and optional resource `anchors` and `shorthand_base`. Anchors keep the requesting tool's resource links. A shorthand base such as `DOC-7` produces `DOC-7_A1`; without it, the workspace uses the project's next `WS-N` name. Both forms retain anchors.

Extension `projectFiles` reads the default workspace. `workspaceFiles` reads the selected workspace. Sessions, terminals, file mounts, extension discovery, and provisioning resolve workspace targets. Planner's commit-based implementation and review actions require Git; other tools remain available in plain folders.

## Location discovery and deletion

The CLI finds the nearest ancestor `.pstdio/config.json`, without asking Git for a root. Config identifies a project and workspace; it is not the authority for the project's home. Old config links in discarded folders cannot replace the default workspace.

Folder initialization claims this config before provisioning. Another host's binding is preserved and setup fails with a clear error. Retries accept the same identity. A known obsolete link can be replaced only when it does not belong to a live workspace at that folder.

Host metadata must stay inside the workspace folder. Setup rejects symlinks at `.pstdio`, `config.json`, and its `.gitignore` before writing metadata. Deletion preserves linked metadata. A selected folder alias is still resolved to its canonical folder during onboarding.

Deleting a project or workspace preserves user-selected folders and user files. Providers can remove only the resources they created. Project deletion removes its saved host data and its own matching CLI config binding, so the folder can be opened again. Foreign and malformed config files are preserved.

The native account catalog keeps Cloud membership, outstanding deletion receipts, and this device's copy choice in a private local file. The copy choice is keyed by manager, account, device, and project. A deliberately removed copy stays Cloud only through restart and sign-in. Explicit Download is the entry point that lifts the choice, brings the project to offline readiness, and prepares its folder. Browsing the catalog and reading a receipt leave the copy choice in place. The same device store tracks an incomplete first download until its owners establish readiness, including if Cloud access ends during the download.

Local removal closes admission to new project work, drains admitted mutations, and checks the current upload state. Pending or unknown upload state requires an explicit discard acknowledgement. The device records the removal before it disconnects the project's relay owners and removes its downloaded records, bytes, local recovery data and provider workspaces. The default source folder remains on disk. The device removes a managed folder when it can verify the folder identity it recorded at creation. Older folders without an ownership record stay on disk. A legacy encrypted recovery cache can be associated with its project by a matching authenticated recovery root. Unknown legacy namespaces stay on disk. An interrupted cleanup remains visible in the catalog and resumes with the same device choice.

Permanent Cloud deletion uses a durable retirement receipt in the account manager.
The relay drains admitted work, then fences the scope at storage across all replicas.
Its cleanup removes scoped content and bytes before acknowledging the operation.
A multipart reservation joins the scope when the relay commits its upload ID
and ownership in PostgreSQL. Object storage receives project bytes only after
that commit. The relay reclaims unassigned reservations separately.
A surviving receipt rejects an old access token even after the normal project
storage has been removed. See [relay deletion and diagnostics](../../guides/development/0006-relay.md#permanent-project-deletion).

## Alpha upgrade

The schema upgrade preserves project and workspace IDs and history. It preserves a recorded default workspace folder first, otherwise the earliest linked folder by link creation time and link ID. Other existing workspaces keep their own locations and Git provider references. Remote references stay remote. A project without a recoverable location retains its data and can attach an initial workspace from settings. The upgrade materializes locations before dropping repository tables.
