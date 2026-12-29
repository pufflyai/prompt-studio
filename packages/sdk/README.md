# @pstdio/sdk

The public TypeScript SDK for Prompt Studio. It provides extension contracts, the HTTP client, and prompt helpers. The package is ESM-only; import a declared subpath.

```sh
bun add @pstdio/sdk
```

| Entry point | Purpose |
| --- | --- |
| `@pstdio/sdk/extensions` | Contributions, typed refs, commands, storage contracts, and webview clients |
| `@pstdio/sdk/extensions/components` | Compose native view layouts in JSX and bind independent sources |
| `@pstdio/sdk/extensions/react` | React query and mutation hooks for webviews |
| `@pstdio/sdk/client` | HTTP client |
| `@pstdio/sdk/api` | API request and response types |
| `@pstdio/sdk/resources` | Product resource types |
| `@pstdio/sdk/prompts` | Prompt rendering |
| `@pstdio/sdk/hooks` | Hook API contracts |
| `@pstdio/sdk/data` | Draft layout, frontmatter, and ID/name resolution helpers |
| `@pstdio/sdk/testing` | Command contexts and in-memory adapters for extension tests |

Native extension entries work without React. The React entry requires its declared React and TanStack Query peers. Public declarations include their private contract dependencies and support `skipLibCheck: false` outside the repository.

## Build an extension

Start with the [workbench cookbook](https://github.com/pufflyai/prompt-studio/blob/main/documentation/guides/extensions/0002-workbench-cookbook.md) and [Extension Lab](https://github.com/pufflyai/prompt-studio/blob/main/.pstdio/extensions/extension-lab/README.md). Existing examples cover saved edits, inspectors, shared panels, custom modes, provider refs, and webview cleanup.

Keep package identity in `package.json`. Export `defineExtension(...)` from the manifest's `main`. Install through `pst extensions dev <path>` from a linked project. The same workflow watches native TypeScript, contribution declarations, and webview assets.

A view supplies content. A page owns its route and routed resource, and names one view. A mode supplies the tabs in Side and Secondary, and the chrome. Use `ResourceRef` with `type`, `id`, and optional `label` across these contracts. Main, Side, and Secondary are the panel regions.

Main always shows one full page. Put the sections, side panels, and buttons of a page in its view, with `Tabs`, `Panel`, and `Action` from `@pstdio/sdk/extensions/components`. Use `definePlacement` for a tab in Side or Secondary that stays open while people move between pages of its mode. A placement shows a static view or binds a resource kind to a view. See [Composed views](https://github.com/pufflyai/prompt-studio/blob/main/documentation/references/extensions/0036-composed-views.md).

Page targets change location and can name a section with `tab`. Panel targets preserve the location. Compound targets contain only page and panel steps, prepared before one commit. Commands and external links remain standalone actions. Omitted mode chrome retains host navigation for custom modes too.

Use `qualifyRef(owner, ref)` in provider contract modules. Keep definitions local and pass qualified refs between extensions. For webviews, declare capabilities and call the typed `GuestHost`; `placement.close` closes the calling placement through the normal tab controller.

## Workspace creation

Workspace creation belongs to the host. Use `ctx.workspaces.listProviders()` to
check whether additional workspaces can be created. The existing project
workspace is returned separately by `ctx.workspaces.getDefault()`.

A tree action can call the public host command `workbench.workspace.create`:

```ts
const createWorkspace = commandRef<CreateWorkspaceCommandParams>({
  extensionId: "pstdio",
  id: "workbench.workspace.create",
});
```

It accepts optional `anchors` and `shorthand_base` parameters. The host shows the available providers and their
declared inputs, then creates the workspace with those resource links. Provider
parameters stay nested and are passed unchanged. Cloud providers do not need Git
or a local directory; creation may return while provisioning is still running.

For programmatic creation, call `ctx.workspaces.create()` with an explicit
`provider_id` and provider `params`.

## Dashboard URLs

Use `serializePageUrl({ projectId, page, resource })` to return a dashboard link from a command. The page descriptor contains its `id`, qualified `ref`, and declared `path`; `resource` is optional. The workbench uses the same route and resource codec.

Use `parsePageUrl({ url, projectId, pages })` to resolve a saved link against the expected project and allowed page descriptors. It accepts root-relative URLs and returns a page ID and optional resource, or `undefined` for an unsupported destination. It never fetches the URL. The caller still checks its supported resource kind and owner. A URL grants no access.

Page and panel navigation targets remain the API for opening views and tabs.

## Webview change subscriptions

To run webview commands in a selected workspace, pass `{ workspaceId }` to
`createWebviewClient(host, options)`. Without that option, commands use the project's
default workspace. The host resolves the workspace target and checks project ownership.
The low-level `commands.execute` bridge accepts the same `workspaceId` field.

Use the typed client's `events.subscribe(event, listener)` to refetch after a command changes data:

```ts
const client = createWebviewClient<typeof commands>(host);
const stop = client.events.subscribe(
  { kind: "event", id: "notes.changed" },
  () => void reloadNotes(),
);
// Dispose when the view unmounts.
stop();
```

Local event refs use the client's extension owner: `{ kind: "event", id: "notes.changed" }` resolves to `<extensionId>.event.notes.changed`. Qualified event refs can name another extension in the same project. String IDs are already resolved and stay unchanged. Host-owned and command-lifecycle refs follow the runtime's rules through the shared `resolveEventReferenceId` helper. Commands emit events after committing their changes through `ctx.events.emit`.

The host delivers only events matching the view's project. Projectless events reach global views only. Listeners also run when host sync connects or reconnects, so a mounted view can reconcile missed changes. Load current data when mounting, then subscribe; events are invalidations, not stored records or an exactly-once stream. Duplicate refetches must be safe. The subscription does not reload the webview document or grant new permissions.

## Package delivery

Development and installed consumers both load built SDK entries. Repository development builds this package before starting the source CLI. Builds stage release files under `.publish` through the shared release script. Package verification installs those same staged artifacts into a temporary directory outside the monorepo and checks every entry point.

Host authors should use the [workbench guide](https://github.com/pufflyai/prompt-studio/blob/main/documentation/references/workbench/0001-overview.md). Extension authors should use this SDK and public UI packages.

## Workspace contracts

The host gives each project one default workspace, local or remote, and uses workspace APIs for execution and files.
Use `ctx.projectFiles` for the project's default workspace and `ctx.workspaceFiles`
for the invocation's working files. Project file operations check the current workspace
readiness and file capabilities. Remote workspaces never fall back to local files.

`ctx.workspaces.getDefault()` returns the project workspace.
`ctx.workspaces.listProviders()` returns available providers, their optional `icon`, and their parameters.
Render these declared parameters after the user selects a workspace type. The Git
provider supplies a **Base branch** selection; cloud providers supply their own fields.
A command that creates a workspace can declare `params.workspace({ providers })`. The
dashboard then renders this same form, and the command receives `{ providerId, params }`.
Local setup failures reject creation with the saved workspace ID and setup error.
The workspace remains available for diagnosis and retry.
Workspace context records expose `root_path` for a local directory. Remote workspaces have no local root.

The SDK client exposes `client.workspaces.queryProviders(projectId)` and
`client.filesystem.createDirectory({ parentPath, name })`.
Directory creation accepts one child name under an existing parent.

Webviews can set `workspaceId` in `createWebviewClient(host, { workspaceId })`
to run commands in that workspace. The host validates project ownership.

`EXTENSION_API_VERSION` is the current host API version, such as `0.1.0`. Declare a caret
range in `engines.pstdio`, such as `^0.1.0`, so the extension keeps loading across additive
host releases. Raise the minimum only when the extension uses a newer API. On `0.x`, a new
minor is a breaking release. See
[API versioning](../../documentation/references/extensions/0014-api-versioning.md).
