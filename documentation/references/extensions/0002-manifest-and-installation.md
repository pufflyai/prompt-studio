# Manifest and installation

Every extension is a package with a `package.json` manifest and an entry file. This page covers manifest fields, installs, updates, and IDs.

## Package Manifest

Hosts with the short manifest syntax accept `engines.pst` and the matching `pst` settings block. To opt in, use `engines.pst` alone for the host API range. For example, an extension that only targets these hosts can declare `"engines": { "pst": "^0.6.8" }` and `"pst": { "scope": "repo" }`.

For a new release, **every** range in `engines.pst` must start at 0.6.8 or later. This includes each term separated by `||`. The registry rejects incompatible uploads, including prebuilt archives. Packaging leaves the manifest unchanged. The publisher can upload the exact same archive again to restore missing catalog details for an existing release. Changing any bytes requires a new version.

Prompt Studio 0.53.0 uses API 0.6.7 and selects releases by API range before downloading them. It can only read the original fields. To publish for that host, use `engines.pstdio` and the `pstdio` settings block shown below. Hosts that understand the short syntax still accept ranges starting at 0.6.7 for local development.

Two early nightly builds, `0.53.1-nightly.20261219030217` and `0.54.0-nightly.20261220030223`, report API 0.6.8 but still require the original fields. Update those builds before installing extensions that use only `engines.pst`.

When `engines.pstdio` is present, the host uses the original fields and ignores unrelated `pst` keys. With only `engines.pst`, the host accepts an existing `pstdio` settings block too. If both blocks are present in this mode, they must match. Publisher IDs and npm imports stay the same.

Every extension package must include a `package.json` next to its entry file.

```json
{
  "name": "planner",
  "version": "0.1.0",
  "displayName": "Planner",
  "description": "Planner workflow extension.",
  "icon": "Kanban",
  "publisher": "pstdio",
  "main": "./extension.ts",
  "engines": {
    "pstdio": "^0.1.0 || ^0.2.0"
  },
  "pstdio": {
    "scope": "user"
  }
}
```

Required fields:

- `engines.pstdio`: one or more caret ranges of the extension API, separated by `||`, such as `^0.1.0` or `^0.4.2 || ^0.5.0`. The ranges must include the running host's `EXTENSION_API_VERSION` unless the [0.7 upgrade exception](0014-api-versioning.md#upgrade-to-api-07) applies. Exact versions, tilde ranges, wildcards, and prerelease tags are not accepted. See [API versioning](0014-api-versioning.md).
- `name`: package name and project-facing scope, matching `^[a-z][a-z0-9-]*$`.
- `version`: extension package semver.
- `publisher`: publisher id segment, matching `^[a-z][a-z0-9-]*$`.
- `main`: relative path to the extension entry file inside the package.

Optional fields:

- `displayName`: dashboard display name. Falls back to `name`.
- `description`: dashboard/catalog description.
- `icon`: a shared Lucide name (for example `Kanban`) or an extension-owned SVG path beginning with `./` (for example `./assets/icon.svg`). Include the SVG in the package's `files` list when one is declared. Paths and symlinks must stay inside the package. SVG assets must be at most 256 KiB; the host checks their size before reading their bytes. An unavailable, invalid, or oversized optional icon produces a warning and the extension loads with the fallback icon; publishing an archive with an invalid declared asset is rejected. The host exposes image bytes rather than local file paths; SVGs render as images, never inline HTML. Existing icon names retain their normal resolution and fallback. Missing or unknown icons use Tool Case.
- SVG images retain their own colors. For a monochrome `currentColor` SVG, define its color inside the asset. A `prefers-color-scheme` media rule follows the embedding app's light/dark `color-scheme`; it does not inherit the surrounding text color.
- PSX may provide a Lucide name or a public SVG data URL. PSX retains a packaged `./assets/icon.svg` declaration as release metadata and stores its immutable image bytes separately from the database. Discovery resolves those bytes through the release icon endpoint and exposes a public SVG data URL to the UI. A registry outage may leave the fallback icon before installation; installed extension icons remain available from their package.
- `pstdio.scope`: install/load scope, either `user` or `repo`. Defaults to `user`.
- `pstdio.runtimeCli`: executable name for a prebuilt harness, such as `codex`. Declare the private CLI
  package in `dependencies` and pin it in the Bun lockfile. Before an action needs the CLI, Prompt Studio
  checks the runtime PATH and then reuses or installs the private dependency tree if needed. The
  harness retains responsibility for resolving and validating the executable.
- `pstdio.backendRuntime`: no longer used. Every backend runs in its own worker process; see
  [Process runtime](#process-runtime). Packages that still set it load unchanged, and the host
  ignores the value.
- `pstdio.processEnvironment`: names of host environment variables the extension may ask the host
  to pass to the children it starts, such as `["ANTHROPIC_API_KEY"]`. See
  [Host environment names](#host-environment-names).

### Extension packs

From extension API 0.6.6, a package can declare `extensionPack`, a nonempty array
of up to 100 unique publisher-qualified extension IDs:

```json
"extensionPack": ["pstdio.planner", "pstdio.notes", "alice.reports"]
```

Publish the package with `pst extensions publish ./my-pack`, and install it with
`pst extensions add alice.my-pack`. Its publisher owns the pack definition;
members can come from any publisher. Versions, credentials, integrity checks,
compatibility and withdrawal use the same PSX contracts as other extensions.
Packs can also contribute ordinary extension functionality; a grouping-only
package exports an empty extension from its entry file.

Installation resolves compatible member releases and reuses installed tools.
Nested packs are supported, shared members install once, and cycles are rejected.
Removing a pack keeps its members and their data. An upgrade adds the new
members without deleting tools removed from the pack definition. If a member
fails, successful member installs remain available and the operation can be retried.


Derived fields:

- Extension id is always `${publisher}.${name}`.
- Command ids, CLI paths, artifact paths, themes, templates, and skills are scoped by package `name`.

Invalid packages produce diagnostics from `pst extensions check`. Missing manifest fields, invalid `main`, unsupported `engines.pstdio`, and entry import failures are reported with the package path.

### Scoped checks and versions

`pst extensions check` asks the API host to check its user and repo-local roots. Run it inside a linked project. Use `--scope repo` or `--scope user` to check one host root. Errors outside the selected scope do not affect the result. Repo scope requires a local default workspace.

`pst extensions check <path>` checks a local source folder for authoring. It does not install files or start the API. It compares `engines.pstdio` with the extension API version built into the `pst` you ran, not with your runtime's version. See [which version each check uses](0014-api-versioning.md#which-version-each-check-uses).

Both forms start with a header that names what was checked and which versions were compared:

| Line | Source check (`<path>`) | Installed check |
| --- | --- | --- |
| `Checked:` | `source folder <absolute path> (not installed, so no host took part)` | `extensions installed on the host at <API URL> for project <id>` |
| `This pst:` | Extension API, `pst`, and SDK versions of the `pst` you ran. | The same versions. The host checks `engines.pstdio` with its own extension API version, which it does not report yet. |
| `Manifest extension API range:` | The range in the source's `package.json`, or `not declared`. | Not printed. A range the host rejects appears as a diagnostic. |

When a source check rejects the manifest range, the error says `this pst provides <version>` instead of `this host provides`. The host's own checks keep the host wording. If your runtime is a different release than that `pst`, the error describes the tool, not the extension: use the `pst` from the runtime's release, or install the extension and run the installed check.

`--json` uses one envelope with a different result key for each form:

| Key | Source check | Installed check |
| --- | --- | --- |
| `target` | `{ "kind": "source", "path" }` | `{ "kind": "installed", "projectId", "host" }` |
| `versions` | `cli`, `extensionApi`, and `sdk` of the `pst` you ran, plus `manifestRange` | `cli`, `extensionApi`, and `sdk` of the `pst` you ran |
| Result | `check`: the local checker's report, including the resolved `runtime` | `checks`: one entry per host root, each with `scope` (`user` or `repo`), `extensionsRoot`, `errorCount`, `warningCount`, `diagnostics`, and `hostCompatibility` |

`versions.extensionApi` is never the runtime's version. Compatibility status and errors are reported for each checked root.

| Component | Version source | Compatibility rule |
| --- | --- | --- |
| CLI | Installed `pstdio` package | Owns the bundled runtime and dashboard release. |
| Extension API | `EXTENSION_API_VERSION` | Checks `engines.pstdio` with the [0.7 upgrade exception](0014-api-versioning.md#upgrade-to-api-07). |
| SDK | `SDK_VERSION` from `@pstdio/sdk/extensions` | Shares the public fixed release group; its package number is separate from the host contract version. |
| Dashboard capabilities | The capability table that ran the check | Each declared contribution must have a supported host capability. |

API 0.7 keeps local and installed extensions that declare support for 0.6.7 and omit a 0.7 range. No manifest edit is needed. If the host still rejects a declaration, repair the extension at its source. A catalog extension is
upgraded to its build for this host. Any other extension is fixed in its source folder: update the
code for this API, add a caret range for the host's API version to `engines.pstdio` in its
`package.json`, then reload it. An extension that requires a newer API needs a newer Prompt Studio release or an extension build
for this host.

## Installing And Updating

Publishers can include a data-only Contributions preview alongside
the package. The preview describes the compatible release and is tied to its
package digest. The extension catalog card remains available when a release
has no preview.

Installs and updates are explicit. Source that appears in the extensions root is never adopted on its own.

With [Teams and Managed Extensions enabled](../../guides/features/0017-settings.md#feature-flags), team owners can require a frozen package through **Settings → Cloud → Teams → Managed Extensions**. The host installs
that verified revision automatically in projects the signed-in member can access. Extension inventory
reports `choiceRestriction` for the project's enablement choice and `sourceRestriction` for updating,
reloading or uninstalling a source shared with a required team instance. `team-managed` explains the
owner's requirement; `policy-unavailable` means Cloud access must be verified first. A personal instance
can remain disableable while its shared source is protected. These optional presentation fields refresh
with account policy changes; the native host authorizes every mutation again.

Packaged hosts include verified PSX packages for Home, Sessions, Onboarding and Prompt Studio Skills. These four work offline at first launch. Git is only needed for explicit GitHub installs and Git operations.

- `pst extensions add publisher.name` selects a compatible PSX release.
- [GitHub installs](#github-packages) stay pinned to the approved commit. Repeat the install to select another revision.
- Editing a folder under the extensions root does not change what a project runs. The extension is
  marked as having local changes (`updateAvailable`), and the project keeps running the version it
  adopted.
- Choosing **Reload** in the extension panel validates the source on disk and adopts it. Nothing is
  fetched: the source folder is the truth. If the source is refused, for example because it targets
  a different `engines.pstdio`, the previously adopted version keeps running and Reload stays on offer.
- A verified PSX install shows **Upgrade** when a newer compatible release is available.
  Upgrade downloads that release, validates it in staging, replaces the installed source and adopts it.
  Upgrade compares the working copy with the original release, including edits previously adopted
  through Reload. If the original cannot be verified or local files differ, the host keeps the
  working copy and reports that local files were kept. A separate local copy selected in a project
  also takes precedence over automatic replacement of that project's provider.
- When a compatible prebuilt bundle is available, the host verifies it alongside the editable
  source. Registry inventory can prefetch both before the user clicks. Those artifacts skip
  dependency installation and webview builds when they match the selected release and host.
  Source-only releases still prepare and validate on the device.
- Existing Git installs and copies without a verified registry source stay under local control.
- When the original source cannot be verified, **Choose version** lets you keep the current provider or use the published version. A verified difference from the original enables conflict resolution. The review combines independent edits and **Apply upgrade** checks the live source again before replacement.
- **Resolve with agent** opens an unsent session draft containing the staged comparison.
  Edit and send it, then paste the reply into **Import agent proposal**. The review checks the
  proposal's revision and lets you inspect or validate it before applying. Closing the
  review saves your choices. **Keep current version** cancels the review.
- If an enabled local provider shares a catalog identity and its folder is its own git checkout,
  **Review published version** shows its incoming release. **Use published version** switches this project to a separate provider
  and retains the local folder and the provider selections of other projects.
- In the extension panel, every row that can take a newer release shows an upgrade button next to
  its switch. The button upgrades only that extension. **Upgrade all** in the panel header runs
  up to four upgrades at once, using the connected host's capacity. Its progress bar counts completed
  attempts. Each row shows Waiting until a worker starts, then a spinner. A successful upgrade
  updates the version and clears progress. A successful install moves the extension from Available
  to Installed. Install and upgrade failures can be retried in place. Dismissing a row failure
  preserves the batch count. The extension switch shows a spinner inside its thumb while it updates.
- Overlapping catalog changes share one workspace refresh per project. Changes arriving during a
  refresh revisit workspaces that already processed the older catalog. Healthy workspaces keep their
  ready state while files update. Session launches wait for maintenance to finish.
- `pst extensions update [name]` runs that same host-owned upgrade path for the project in the
  current folder, or the one named with `--project-id`. When `name` is omitted, it upgrades every
  instance the host marks as eligible. The command does not replace healthy local sources or change
  whether an extension is enabled.
- Use `pst extensions review begin <name>` to stage or resume a review from the terminal.
  Its response includes the review ID and revision for subsequent `read`, `file`, `save`,
  `validate`, `apply`, or `cancel` operations. Use `--project-id` to select the project
  outside its folder.
- A release hidden from discovery can still support explicit installation by ID and upgrades. Uninstall can retain disabled instances and user data. Reinstalling at the same path restores the instance and its data.
- An adopted extension whose `engines.pstdio` the host rejects is shown as an error in the
  extension list and detail view. The error names both API versions. When the host can replace the
  source with a release, it tells the owner to upgrade; otherwise it tells the owner to fix the source.
- Every load error offers Copy error. Copy error puts the error code and message on the clipboard.
  Catalog extensions that can take a newer release also offer Upgrade. A local extension is fixed in
  its source folder, and **Reload** then adopts the fixed source.
- Dropping a folder and `pst extensions add <path>` install source on the API host. The CLI can use files already in the host project folder directly. Both follow the manifest scope: user extensions go to the host's `$PSTDIO_HOME/extensions/<name>`; repo extensions go to its `<project>/.pstdio/extensions/<name>`. Both need a linked project. Dependencies and ignored files are excluded; `.git` is preserved. The host installs dependencies, validates in staging, enables the result, and provisions workspace skills.
- **Link folder** and `pst extensions add <path> --link` install a folder on the API host's own disk instead of uploading it. A folder without `package.json` is refused. A linked install records the folder and its content hash in the source ref (`link:{"path","hash"}`); when the hash changes, the extension offers Upgrade, which reinstalls from the folder, keeps the previous copy as a backup, and does not merge. Dependencies stay in the host's copy, so the shared folder never receives `node_modules`. A folder that is not available on the device, such as one not yet synced, offers no update.
- An existing install is refused unless `--force` is set. The dashboard asks before replacing it. Replacement affects every project using that installed source. A failed validation leaves the installed files intact.
- The shared request is `POST /v1/projects/{projectId}/extensions/install`. JSON uses `{ source: { kind: "catalog", name: "publisher.name" }, installName?, expectedId?, expectedTarget?, force?, skipInstall? }`. Multipart uses `kind=upload`, `folderName`, one `files` part per relative file path, and optional `installName`, `force`, `skipInstall`, and `development` fields. Boolean form fields use `"true"` or `"false"`. A successful response is HTTP 201 with `{ source, extension }`.
- `client.extensions.install(projectId, request)` and `client.extensions.install(projectId, { upload: formData })` use that route. A host-owned project source can use `{ source: { kind: "project-folder", path: "relative/folder" } }`. Paths must stay inside the host's local default workspace, including through symlinks. Any absolute folder on the host uses `{ source: { kind: "host-folder", path, link? } }`; `link: true` makes it a linked install. Linked instances report the folder as `linkedFolder`.
- Webview bundles are reused across restarts while their inputs are unchanged. Startup checks them
  in the background and does not wait. Editing an installed folder still rebuilds that extension's
  webview assets, so an open webview updates while you work. Only its contributions wait for the
  update, because those are what the project agreed to run. If an extension fails to load, for
  example before its dependencies are installed, a webview request loads it again once its
  `package.json`, the files its entry imports, or its installed dependencies change. Reload always
  loads it again. A restart is not needed.
- Extension contribution modules are bundled in the managed runtime cache in development and
  packaged hosts. Dependencies use their published exports, independently of the host's development
  import conditions. Package asset URLs still point to the installed source files. These bundles
  are reused across restarts while the extension's source, its installed dependencies, Bun, and the
  host executable are unchanged. Once a changed source loads, earlier bundles of that folder that no
  load still uses are removed. Bundles of another host executable are removed after a week unused.
  An interrupted copy or a partially written bundle is never reused. Bundling runs in its own
  process, so build macros never run in the host, and it must finish within 2 minutes. A macro that
  never returns fails the load instead of blocking it.
- A webview whose entry file is missing reports a build failure that names the file. The project's
  other tools still load, and adding the file builds it again.
- Each webview build runs in a new Bun process, so a build after an update reads the dependencies
  that the update installed ([ADR 0070](../../adrs/0070-temporary-build-extension-webviews-in-a-child-process.md)).
  A webview request also rebuilds a bundle whose published module is missing, for example after its
  cache folder was removed. A webview request does not retry a failed build until the build's inputs
  change. Reload, a new install, or a change in the extension's folder builds it again.
  Reload waits for the current result even when a watcher started the build. A compile error in an
  existing entry shows the error page. If the entry or manifest is missing, the workbench can serve
  the [verified accepted page](#recovering-an-extension-page). A result for a removed or replaced view is discarded.
- Skill files are read from the installed folder. Editing a folder that ships skills or a
  `workspace.provision` hook re-provisions the workspaces of every project that runs it, so agent
  skill folders such as `.agents/skills` match the edit. A write that leaves the folder's content
  unchanged does not re-provision.
- `pst extensions dev <path>` watches the author’s local files and sends changed source to the host. The host reuses installed dependencies when their inputs match, reinstalls changed dependencies, and reloads the extension.
- Dependency installs never run package code. The host runs
  `bun install --frozen-lockfile --ignore-scripts`, adding `--production` for normal installed copies. Development refreshes also install development dependencies.
  Lifecycle scripts (`preinstall`, `postinstall`, `prepare`) do not run, for the extension or for any
  dependency, and `trustedDependencies` does not change that. An extension that needs a build step
  must ship the built files. When the source has a `bun.lock`, the install uses exactly what it names
  and fails if it no longer matches `package.json`; run `bun install` in the source folder and keep the
  updated lockfile. A source without a `bun.lock` resolves from `package.json`, and no lockfile is
  written. The host checks `package.json` before it installs anything. It imports the entry to
  validate it only after the install.

### GitHub packages

Use an ordinary [extension manifest](#package-manifest) at the repository root or
in a self-contained folder. Include the entry point, assets and any build output.
Publish dependencies that would otherwise require a parent workspace. No additional
index, release files or PSX account are needed.

The installation host needs Git and access to the repository. For private projects,
check that host’s Git access or install a local clone. Never paste credentials in the
URL. Select a relative folder with forward slashes. Use `.` for the root. Paths
cannot traverse links or include `..`, backslashes or `#`.

Inspection reads tracked metadata without running package code. It skips dependency
folders, caches, links and submodules. Limits include 50,000 entries, 256 manifests,
4 MiB of manifest data and 64 MiB of selected files. If discovery exceeds a limit,
specify the exact folder. The selected package must contain regular files only.
The installer uses the approved commit even if the branch moves. If that commit
is unavailable, inspect again. Installed GitHub copies expose `gitSource` with
`url`, `commit` and `path`.

### Review an install through the SDK

The following operations require project installation rights. Their HTTP endpoints
use POST under `/v1/projects/{projectId}/extensions/`.

For PSX, call `install` with `source: { kind: "catalog", name: id }` and a matching
top-level `expectedId`. The host reads the scope from the verified package.
If the API returns HTTP 409 with code `extension_target_changed`, use the
destination in `error.details` for step 3 below. Retry only after approval.

1. For GitHub, call `client.extensions.inspectGitHub(projectId, { url, path, ref })`
   (`inspect-github`). Both path and ref are optional. A ref has `kind` (`branch`,
   `tag`, `commit` or `auto`) and `value`. Select a compatible candidate from
   `candidates` and keep the returned URL and commit.
2. Call `client.extensions.inspectInstallTarget(projectId, input)` (`install-target`).
   Supply `{ id, scope, installName, github: { url, commit, path } }` for GitHub.
   The default GitHub install name is the ID. For uploads, omit `github` and
   supply the folder name as `installName` unless overridden. For a folder on
   the host, use `{ hostFolder, installName? }` with an absolute path.
3. Review the host, project, scope and `existing` copy, including local edits
   and other projects affected. If `existing.switchOnly` is true, the active
   copy stays on disk. If `existing.activeSource` is set, show both the retained
   active source and the destination that will be overwritten.
   For an approved switch or replacement, pass `force: true`
   and `expectedTarget` from `existing` to `install`. A changed destination
   requires new approval. For a new installation omit both fields.
4. For GitHub, pass `source: { kind: "github", url, commit, path, expectedId, trustSource: true }`
   using the selected candidate’s ID and path. For reviewed folders, include
   `expectedId` and `expectedScope` alongside the source or as multipart fields.
   For a host or project folder, pass the returned `expectedSource` so that
   changes to the chosen folder require fresh review. For an upload, use the
   same files you inspected. Keep the same install name throughout.

### Migrate a custom catalog

Remove `PSTDIO_EXTENSION_CATALOG`, `PSTDIO_SIGNED_EXTENSION_CATALOG` and
`PSTDIO_EXTENSION_CATALOG_TRUST_FILE` from the host environment. Remove legacy
Git values of `PSTDIO_EXTENSION_RELEASE_REF`. For a private PSX registry, set
`PSTDIO_EXTENSION_RELEASE_REF=psx:https://your-registry.example` before restarting
the host. Without an override, the host uses public PSX. Legacy selectors block
catalog operations until corrected. Installed tools remain usable.

Publish packages to PSX or share them directly by folder or GitHub URL.
Use full IDs for [CLI installs](../cli/0011-extensions.md#install-and-update).
The deprecated `catalog` source’s `ref` field now returns a migration error.
A GitHub URL and approved commit replace named branch installs.
Existing Git copies stay pinned. Review any switch to PSX explicitly.

## Trust

An installed extension's backend runs in its own worker process with the access of the user's
account. It can read files, the environment described below, and stored connection secret files. The
process isolation model is in [ADR 0058](../../adrs/0058-isolate-extension-backends.md).

### Process runtime

The host never imports an extension entry. A private worker process evaluates it. Projects that
enable the same source use the same worker, and identical sources can share a worker. Commands,
middleware, private handlers, hooks, schedules, harnesses and providers run in the worker, so a slow
or CPU-heavy handler no longer blocks the workbench. Module state belongs to the worker: the host
never shares it, and a worker that stops or crashes starts again with fresh module state. After a
reload, the next call for that source starts with fresh module state even if the source is unchanged.
A worker serving another source keeps running.

The host reads an entry's contributions once per prepared revision. A short-lived worker evaluates
the entry, reports its definition and stops, and the host stores that definition with the revision.
Later loads and later host starts use the stored definition, so a worker starts only when one of the
extension's handlers first runs. Changed source is a new revision and is read again. Because the
definition is read once, it must not depend on the time, the environment or other values that can
change between evaluations; compute those in handlers. A worker whose entry reports a different
definition than the stored one is refused with `backend_unavailable`, and the next load of the
extension reads the entry again. Extensions without handlers, such as theme or template
packages, never start a worker after that first read.

New manifests using `engines.pst` must omit `PST_API_TOKEN`, `PST_AUTOMATION_TOKEN` and `PST_INVOCATION_TOKEN`. These names cannot supply host credentials. Workers never inherit them. Existing `engines.pstdio` extensions keep their declared names and grants. An authorized child may still use an unrelated provider value unless the corresponding host token is set or the value duplicates a host credential.

The worker's `process.env` is the host's environment without Prompt Studio's credentials and the
registry credentials: `PSTDIO_` names containing `TOKEN`, `SECRET`, `KEY`, `PASSWORD` or
`CREDENTIAL` (such as `PSTDIO_API_TOKEN`), anything starting with `NPM_CONFIG_`, `NPM_TOKEN`,
`NPM_AUTH_TOKEN`, `NODE_AUTH_TOKEN` and `BUN_AUTH_TOKEN`. Settings such as `PSTDIO_HOME` and
`PSTDIO_SESSION_ID` stay. Provider keys,
proxy and certificate settings in the environment that starts Prompt Studio are therefore visible to
backend code, as they were when backends ran in the API process. Children started through
`ctx.process` and `ctx.terminal` keep the narrower allowlisted environment, plus the
[`envFromHost`](#host-environment-names) names a person allowed. `envFromHost` controls which values
reach those children; it does not hide a host value from the worker. A value that no extension code
may read must not be in the environment that starts Prompt Studio.

It is not a sandbox. The worker still runs as your OS account and can read the same files as the
host, including the Prompt Studio home folder.

Handler code in the worker can use every `ctx` member. Functions you pass to the host, such as a
`storage.migrate` callback or a `storage.observe` listener, and functions or async iterables the
host returns, such as a `close()` handle or `log.follow()`, work across the process boundary. They
stay valid while either side still holds them.

`terminal.openSession` and `process.spawn` return their handle at once, as in the host. Their
methods reach the host's handle in call order once it opens, without waiting for each other, so a
`kill` is never held behind a `write` the child does not read. A spawned handle's `started` and
`exited` are the host's promises, and its output arrives as `Uint8Array` chunks. The handle's `id`
is created in the worker, so it differs from the host's own id. The host still ends a terminal
session when the call that opened it ends, and a spawned child when its
[lifetime](0003-command-and-process-api.md#streaming-processes) ends. Harness contexts also reach
`targetFiles.readText`.

`ids.create`, `records.id` (also inside
`storage.scope(...)`), `positions.between`, `urlFor` and the middleware helpers are computed in the
worker with the same results as the host. `Blob` arguments and `ReadableStream` results, such as
`storage.assets.stage` and `read`, work across the boundary.

A worker that has run nothing for 10 minutes stops, including the worker of an extension that was
disabled. The next authorized call starts it again. By default, children started directly by
extension code, such as with `Bun.spawn`, share the worker's process group on POSIX or its Job
Object on Windows. The host uses these groups for cleanup and tracks POSIX descendants it observes
before they reparent. An independently detached POSIX child can reparent before the host observes
it and survive an immediate hard crash. Use `ctx.process` or `ctx.terminal` for host-managed process
lifetimes tied to the call or extension.

The host watches each worker from outside:
- A worker whose event loop does not answer for 60 seconds is stopped, for example one stuck in an
  endless loop. Time the host itself was blocked does not count.
- The host stops a worker above 2 GiB of resident memory. It checks memory on load and on
  heartbeat replies. When native process readings are available, the host also samples the worker
  every 500 ms, even if its event loop is blocked.
- The same samples track CPU time. The worker can use 500 ms of CPU per second plus a burst of
  6 seconds of CPU time. Using less restores the burst allowance. Using one full core continuously
  exhausts it in about 12 seconds, even if the worker keeps answering heartbeats.

These checks cover the worker process. They do not measure separate child processes or prevent
spikes between samples. If native readings are unavailable, heartbeat and reported memory checks
continue.

A worker may have 4,096 regular calls to the host in flight. Further regular calls fail with
`extension_overloaded` until some finish. Cleanup calls such as closing a stream or stopping a process
have a bounded reserve so they can release work at the limit.

Its running calls fail with `backend_unavailable`. A worker that stops unexpectedly 3 times within a
minute is not started again for 30 seconds; calls fail with `backend_unavailable` until then. These
limits are not yet calibrated on every supported device.

An `AbortSignal` you pass to a host call, such as `sessions.stream(id, onEvent, { signal })`, still
cancels it. When your handler returns, the host closes any stream or iterator it left open.
Functions the host hands your handler, such as the `close()` that `storage.observe` returns, work
until the handler returns. That includes cleanup that runs after the handler is cancelled, so close
them in a `finally` block. An error your handler throws keeps its name, message, `code` and its
other properties whose values are strings, numbers, booleans or `null`.

Harnesses run in the worker too. A session handle that `start` or `resume` returns, with its `done`
promise and methods, keeps working until the host releases it. The event sink's `getMessages()` stays
synchronous. Workspace types, text sources and resource hierarchy providers run in the worker as well. Other arguments and results
must be plain data: objects, arrays, strings, numbers, booleans, `Date` and bytes.

A promise rejection your code leaves unhandled is logged and does not stop the worker. A worker that
crashes rejects its running calls with `backend_unavailable`. The host does not
retry them. The next call starts a new worker. When a changed source first runs a handler, the old worker
stops before the new one starts, unless another folder with identical content still uses it. A
changed source the host refuses leaves the old worker running.

### Host environment names

`pstdio.processEnvironment` lists the host environment variables an extension may pass to the
children it starts with `ctx.process`. It holds names, never values. Each entry must be an exact
variable name (letters, digits and `_`, not starting with a digit), listed once. Wildcards are
rejected. So are names reserved for Prompt Studio and package registries: anything starting with
`PSTDIO_` or `NPM_CONFIG_`, and `NPM_TOKEN`, `NPM_AUTH_TOKEN`, `NODE_AUTH_TOKEN` and
`BUN_AUTH_TOKEN`. An invalid list stops the extension from loading, with an
`extension_manifest_invalid_value` diagnostic.

```json
{ "pstdio": { "processEnvironment": ["ANTHROPIC_API_KEY"] } }
```

Declaring a name grants nothing. To ask for a credential, return a label for each name in
`credentialFields` from your [Settings controls query](0014-api-versioning.md) when
`supportsCredentialFields` is true. For example, return
`credentialFields: { ANTHROPIC_API_KEY: "Anthropic API key" }`. Handle `validateOnly` without
writing in your apply handler. The host renders password fields and saves their values in the
system credential manager. The extension's query and apply handlers never receive those values.

Enter a value and click **Save** to make it available to the extension in this project.
An empty field keeps the saved value. Choose **Remove** and save to delete it and revoke
the name. Removing credentials alone does not run the extension's apply handler.

For existing integrations that use a variable from the server's launch environment, the CLI
can grant or revoke access explicitly.

```sh
pst extensions permissions show acme.agent
pst extensions permissions grant acme.agent --names ANTHROPIC_API_KEY --source-identity <sourceIdentity from show>
pst extensions permissions revoke acme.agent
```

Both workflows use the owner-authenticated endpoint
`/v1/projects/{projectId}/extension-process-environment/{extensionId}`.

- `GET` returns the requested and granted names, stored credential names and `sourceIdentity`.
- `PUT` with `names` and `sourceIdentity` replaces the grant. Supplying `credentials` preserves other grants for that source.
- `PATCH` takes `sourceIdentity` and a `credentials` object. A string saves that credential. A `null` value removes it and revokes just that name. Omitted names stay unchanged.
- `DELETE` revokes the entire grant and removes all its stored credentials.

Both `PUT` and `PATCH` return `409` if the source changed after the caller read its identity.

A grant covers one project. Values saved in Settings stay available across verified updates of
the same extension from the host's configured registry, in the same folder, when the requested
names stay the same. If that list changes, review the credential fields in the extension’s
settings and enter the values you want to use.

Locally changed code, a different origin, and names inherited from the launch environment
need fresh permission after a source change. Grants saved before origin tracking remain tied
to the exact source. The host stores grant metadata locally, outside synced project files. The extension requests a granted name per child with `envFromHost`; see
[Host environment values](0003-command-and-process-api.md#host-environment-values).

A grant controls which values reach a child. It does not limit file access: the extension and its
children still run as your account and can read the same files you can.

This replaces the `PSTDIO_EXTENSION_PROCESS_ENV` host variable, which shared values with every
child an extension started, in every project. The host no longer reads it.

Repo extensions are discovered and enabled when a project opens, and their entry code runs at that
point. User extensions stay disabled until someone enables them. The planned trust step, which reads
only `package.json` until a person approves the folder's content hash, is in
[ADR 0059](../../adrs/0059-trust-step-for-repo-extensions.md).

## Developing A Repo-Scoped Extension

A repo-scoped extension installs into `<repo>/.pstdio/extensions/<install-name>`, which is often the
folder you are already editing. When the API is on the same machine and owns that same folder, `pst extensions dev` validates it in place through the host route. Untracked and ignored files survive. Against a remote API, the local source is uploaded into the host’s installed copy.

Every refresh republishes what the folder declares now. A command you removed stops being served,
and a command you added is available at once. Only a validated refresh is adopted. A failed refresh leaves the last valid project snapshot active, so command metadata and execution still refer to the same adopted version.

When a refresh fails, the development loop prints the failure and then `no new runtime published for
<name>`. The previous runtime keeps running, the watcher stays attached, and the next edit retries.

## One Provider Per Extension Id

A project runs one source per extension id. Command execution, webview metadata, and the extension
panel all resolve an extension by that id, so a second enabled source claiming the same id would let
them disagree.

- Enabling a source takes the id from whatever held it before. That covers the extension panel,
  `pst extensions add`, and `pst extensions dev`, where you say which copy you want. The source that
  held the id becomes disabled and stays listed, so you can switch back.
- Discovery never takes an id away. When the project folder contributes a folder whose id another
  enabled source already provides, that folder is registered **disabled**. Nothing that was running
  stops running, and you pick the copy you want in the extension panel.

This matters when a project folder carries a copy of an extension you already installed for your
user. The copy you were already running keeps the id until you say otherwise.

The extension detail view shows the source folder of each installed extension, which is what tells
two copies of the same extension apart.

## Checking installed extension health

Open **Extensions** to see a missing local `package.json` or a missing required dependency before
opening the extension. The host can keep running the accepted version while you repair the folder.
Run `pst extensions check --scope repo` to see directory checks and **Installed instances** for the
project. Use `--scope user` for user installations or omit the scope for both. In JSON, `installed`
lists instance errors with the extension ID, source path, code and message.

Restore the manifest or install the checkout's locked dependencies and check again. To adopt a
changed local definition, choose **Reload** in the extension details. When an upgrade is available,
use **Update available → Upgrade**. Checking never adopts edits or installs packages.

## Changing The Extension API

[API versioning](0014-api-versioning.md) defines the change levels, the one-step-per-release rule, and how APIs are deprecated and removed. When a release breaks the API, update your extension's code, then add a caret range for the new API version to `engines.pstdio`. When a release only adds APIs or fixes behavior, your existing range keeps working.

## Recovering an extension page

If a local webview entry or manifest disappears, the workbench can serve the verified page from the
accepted revision. The error stays visible in Extensions. Restore the missing files or upgrade to a
corrected source. A compile error in an existing entry still opens the error page. Fix the source
and use **Reload**. Repairing one view leaves other views' errors in place.

## Source Layout

```txt
~/.pstdio/extensions/planner/
  package.json
  extension.ts
  README.md
  templates/
  skills/
  webviews/
```

`PSTDIO_HOME` may override `~/.pstdio`.

Packages under `$PSTDIO_HOME/extensions/<install-name>/` are discovered for each project and appear in Extensions as disabled until they are explicitly enabled through the dashboard, CLI, SDK, or API.

Extensions are toggled on or off per project. The source is shared. If one project needs a customized variant, copy the extension folder, change `package.json#name` so the derived id is distinct, modify it, and enable that copy for the project.

See [app-wide settings](0004-contribution-api.md#app-wide-settings) for settings
panel placement and device storage.

## Entry Module

The entry file exports contributions only.

```ts
import { defineCommand, defineExtension, params } from "@pstdio/sdk/extensions";

const createTicket = defineCommand({
  id: "tickets.create",
  title: "Create ticket",
  cli: true,
  params: { title: params.text({ label: "Title" }) },
  async run(_ctx, commandParams) {
    return { created: true, title: commandParams.title };
  },
});

export default defineExtension({
  commands: [createTicket],
  views: [],
  pages: [],
  viewMenus: [],
  placements: [],
  navigationItems: [],
  modes: [],
  resourceKinds: [],
  navigationTrees: [],
  statusBarItems: [],
  statuses: [],
  settingsPanels: [],
});
```

Do not include `id`, `name`, `namespace`, `version`, `description`, or `apiVersion` in `defineExtension()`. TypeScript rejects identity fields on the contribution object.

## IDs And Scopes

For the package above:

```txt
package name     planner
publisher        pstdio
extension id     pstdio.planner
local command id tickets.create
runtime id       pstdio.planner.command.tickets.create
CLI path         pst planner tickets create
artifact root    <repo>/.pstdio/extension-storage/pstdio.planner/
theme id         pstdio.planner.theme.<local-id>
```

Use the package `name` anywhere extension-facing code needs a short project scope.
Publisher-qualified runtime ids are host routing details. Extension code declares local ids and uses typed refs.
For same-extension composition, use the `ref` returned by `defineCommand()`.

Every local contribution id follows one grammar: lowercase kebab-case segments separated by single dots, matching
`[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*`. Dots express local grouping (and derive default CLI paths
for commands): `ticket-status.create` becomes `pst <extension> ticket-status create`. Ownership never lives in the id:
a ref's `extensionId` carries it. `pst extensions check` rejects ids outside the grammar with the code
`extension_contribution_id_invalid`. Host-published refs (for example `workbenchModes.project`) resolve to the
host's registered id without owner prefixing, for every contribution kind; runtime ids such as
`pstdio.planner.command.tickets.create` are opaque routing values that no code may split back into parts.
`contributionRefId(ref, ownerExtensionId?)` and `commandRefId(ref, ownerExtensionId?)` from `@pstdio/sdk/extensions`
are the one implementation of this rule; a ref without `extensionId` belongs to the owner, or to the host when there is none.

This manifest is illustrative. The built-in Planner package is named `pstdio-planner`,
so its extension ID is `pstdio.planner`. Its `list-tickets` command resolves
to `pstdio.planner.command.list-tickets`.

When another extension needs a public command, the provider owns and exports that contract from one module:

```ts
import { commandRef } from "@pstdio/sdk/extensions";

const plannerCommand = commandRef.forExtension({ publisher: "pstdio", name: "planner" });

export const plannerCommands = {
  publish: plannerCommand<{ version: string }, { published: boolean }>("publish"),
};
```

Consumers import `plannerCommands.publish`. They do not repeat the provider identity or rebuild runtime ids.


## Shared contracts

With extension API 0.6.7, publish a reference from a shared module using
`contractRef.forExtension({ publisher, name })<Params, Result>(id, { schema })`.
Use a local contribution ID such as `data-source.query`. A provider passes
`implements: [search]` to `defineCommand`. The owner can be absent. Only the first declaration of a contract ID on a command counts. Use a new
ID for a breaking change.

The handler must accept the contract parameters and return a compatible result.
For optional contract parameters, declare `required: false` explicitly.
With an optional runtime schema, every contract parameter must exist with the
same type, and every required command parameter must be required by the contract.
Workspace providers and fixed choices must accept every value the contract allows.
A mismatch produces `command_contract_params_mismatch` during checks and runtime
loading. The command remains callable but drops out of that contract's results.
See [command discovery](0003-command-and-process-api.md#discover-commands).

## Client and host files

Installing never writes extensions or agent skills into the CLI machine's home. The host provisions local workspace skills. Install global agent skills separately with `pst agents install-skills` on the agent's machine.

Uploads omit `node_modules` and include confined source links as file content. `--skip-install` skips host dependency installation and can reuse matching dependencies already installed on the host. For a local API, CLI sources inside the host's local project use the project-folder input, preserving existing host dependencies and sibling packages. Uploads cannot reuse dependencies that exist only on another machine. `pst extensions test --project-path <context>` preserves dependency context in its private host.

## Extension versions in cloud projects

A cloud project's extension set is normal project data. It is stored as records of the
platform owner `pstdio.published-extensions`. One record per extension holds the selected
package revision and the enabled state. Package metadata and bytes live in immutable
`package:<sha256>` records with the package as their file. Like other records, each one is
its own document ([ADR 0100](../../adrs/0100-one-document-per-resource.md)), and they
sync through the owner's encrypted record stream
([ADR 0102](../../adrs/0102-record-stream-sync.md)). Each package travels as an encrypted
blob before the save that uses it. The relay cannot read extension names, versions or
code.

In a team Cloud project, the team owner can publish, roll back, enable, disable, or remove an extension from the shared set. This requires an active device and project grant. Project members can install and adopt the shared package, use it, and keep private source overrides.

Installing, editing and reloading a source stay local. Explicitly publish a portable
source when other devices should use it:

```sh
pst extensions publication list --project-id <project-id>
pst extensions publication publish <install-name> --project-id <project-id>
```

The result first reports `saved-locally`. Offline edits merge when the device
reconnects. Concurrent publications choose the same package on every device. Package
metadata stays attached to its bytes; an enable edit can merge with a publication.
`--expected-revision` checks the catalog value that the caller inspected.

A new device discovers the set even before it has installed an extension. It downloads
and verifies all selected packages, installs frozen runtime dependencies, and validates
sources, resource prefixes and webviews before switching the whole set in one database
transaction. This work runs in the project's background sync connection; showing the
enabled extensions reads only local rows. Workspace setup runs afterward through the
normal workspace setup queue; its failures belong to the workspace setup status. A failed
transfer or activation keeps the previous usable set. A set that fails to activate is
tried again at once when it changes, and otherwise after a delay that grows from 30
seconds to one hour.
Interrupted encrypted downloads resume from their durable byte offset.

Packages include portable source and assets. They omit dependency directories, checkout
metadata, `.pstdio`, environment files and standard package-manager credentials. Source
links are rejected. Runtime dependencies require a frozen `bun.lock`. Publish packages
whose dependencies can be installed independently; machine paths and credentials stay
local.

Repo-local sources and unpublished edits of a published extension are private
overrides. Catch-up preserves their code. Their record and artifact edits still sync,
but their data migration callbacks do not run. Only the selected, unmodified synced
package can run data migrations. A skipped migration is not recorded, so the synced
version still runs it. An older package can read shared data but cannot change it until
updated. This also applies to file uploads and artifact writes. A selection whose package
cannot be read blocks writes and migrations the same way until it is repaired. Extensions
that are not published keep normal migration behavior. So do published extensions in
projects that the device knows are not cloud projects; while its cloud project list has not
loaded, the override rules apply. See [data migrations](0018-data-migrations.md).

To replace a private override with the selected package, or select a retained package:

```sh
pst extensions publication adopt <extension-id> --project-id <project-id>
pst extensions publication rollback <extension-id> --revision <package-sha256> --project-id <project-id>
pst extensions publication disable <extension-id> --project-id <project-id>
pst extensions publication enable <extension-id> --project-id <project-id>
```

Adoption preserves the instance, storage owner and settings. The previous source folder
stays available. Rollback changes the selected code; it does not undo data migrations.
Rollback, enable and disable first apply the changed set on this device. A change this
device cannot apply is not shared. Rollback also repairs a selection whose package cannot
be read. All published extensions share their enabled state; a local enable is shared only
after this device accepts it. Uninstalling a published extension removes it from the set
on every device. Uninstalling an older copy that this device does not run keeps it in the
set. When several copies share an extension ID, `publish` uses the enabled copy. Automation scheduling still follows its device
assignment; publication does not move execution to another device.

Agents and clients use the same API: `GET` and `POST
/v1/projects/{projectId}/extension-publications`. POST accepts `kind: "publish"` with
`instanceId` and `expectedRevision`; `kind: "adopt"` with `extensionId`;
`kind: "rollback"` with `extensionId`, package `revision` and `expectedRevision`;
or `kind: "enabled"` with `extensionId`, `enabled` and `expectedRevision`.

*Updated at: 2026-12-18*
