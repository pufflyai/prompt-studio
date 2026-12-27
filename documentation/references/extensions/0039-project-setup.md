# Project setup and dashboard commands

Choose a project's pages, add a setup screen, and use the dashboard's own commands and pages from an extension.

## Configure project composition

Extension API 0.4 treats Home, Workspaces, and Cloud as ordinary optional tools.
The project chooses a fully qualified, resource-free page as its default. Page
names, paths, parents, panels, and navigation order belong to extensions.

Read or replace the same public configuration from the CLI or SDK:

```sh
pst projects composition
pst projects composition --value '{"defaultPage":{"kind":"page","extensionId":"example.space","id":"desk"},"resourceOpeners":[{"resourceKind":{"kind":"resource-kind","extensionId":"pstdio","id":"workspace"},"opener":{"kind":"command","extensionId":"example.reader","id":"inspect"}}]}'
```

The SDK client exposes `projects.composition(projectId)` and
`projects.setComposition(projectId, value)`. The HTTP endpoints are
`GET` and `PUT /v1/projects/{projectId}/composition`. Configuration is synced with
the existing project information. An explicit empty configuration stays empty.
Catalog defaults are editable distribution data; enabling an extension preserves
an existing choice.

The default opens when there is no explicit destination or valid saved location.
A missing, disabled, or resource-bound default leaves the existing empty workbench.
Extension management and other available navigation remain usable. The public
`workbenchCommands.openDefaultPage` command opens the configured default explicitly.

A mode that hides the project Sidenav needs its own way out. Give it a control that
runs `workbenchCommands.leaveMode`. The command returns to where the user was before
the mode: the last location in the previous app mode, or the last page in the project
mode. Without one it opens the default page, or the empty project when no default is
available. Users can also click the project name in the header. Both ways out work after
a reload and when the mode was opened by its URL.

Each `resourceOpeners` entry binds a fully qualified resource kind to an ordinary
page or command. An opener command reads `ctx.resource` and returns a normal page,
panel, compound target, or HTTP(S) `href`. It can belong to another extension than the
data owner. A missing opener or unavailable target makes the operation unavailable.
Explicit navigation targets keep their declared destination.

For a linkable web resource, declare the command palette provider's `resourceKind`
and use the same canonical URL for the item's `id` and its `href` target. This lets
the link picker preserve the resource identity. The owner's `resolveMany` can
return metadata and the same web target. Configure a command opener for saved
links in the project composition. Pass `{ includeWeb: true }` as the second
argument to `ctx.resources.resolveMany` or `ctx.resources.resolveOpenings` to
receive web targets. Callers that omit it still receive the reference and
metadata, with no target for a web destination.

For a tree group created at query time, return `collapsible: true` and
`defaultExpanded: true` on its section. Use a stable ID so a refresh respects
a person's decision to collapse the group.

When one paginated query supplies several groups, set `groupsAsSections: true`
on the source section. Return one top-level node per group with a unique section
ID, a label and its rows in `children`. Reuse that ID on subsequent pages to
append rows. Each group uses the standard section header and inherits
`defaultExpanded`. The source section owns the shared cursor.

For changing statuses, return `icon`, `iconColor`, `iconLabel` and
`metadata.liveStatus: true` on the resolved resource. Visible linked views
refresh these resources every 30 seconds and when the tab becomes visible.
Return an `indicator` with an icon, color and accessible label on web results
to refresh their status in the command palette and link picker too.

Use `ctx.resources.resolveOpenings(refs)` or the SDK client's
`projects.resolveResourceOpenings(projectId, refs)` for bare resource links.
`resolveMany` remains the data-owner metadata API. An opener can present an ordinary
kind without a batch metadata resolver. Its command owns any further data lookup.

A binding can also name a `relatedOpenings` command returning
`RelatedResourceOpenings`. This selects automatic previews through the same saved
workbench preferences. Workspaces owns its workspace page choices and related
session selection. It declares scoped conversation navigation through the public
Sessions renderer. Cloud uses normal status/settings slots and the public account
API. Core keeps execution, records, account services, sync, and extension management
independent of those presentation contributions.

This alpha host change removes the old Start/Home/Workspaces presentation aliases,
selectors and redirects. Update callers to configured openers or explicit ordinary
targets. Existing presentation URLs and saved page references may become unavailable.
Workspace and session data stay in their existing stores. Deprecated SDK reference
exports remain available until their separate coordinated breaking removal.
[Native terminal views](0022-terminal-sessions.md#native-terminal-views) bind an
interactive PTY to a view through a serializable launch callback. The host owns
the renderer, workspace validation, transport, and process lifetime.

## Project setup views

Setup views need extension API 0.4.0 or later.

An optional `projectSetup: { view, hiddenSetting? }` on `defineExtension` offers an owned,
declared view after a newly created project opens. The host waits for authoritative enabled
setup contributions before opening anything; absent, disabled or hidden setup shows no setup UI.
Multiple contributions run in declaration order;
closing one advances to the next. An interrupted setup can resume when the project opens again.

`hiddenSetting` names a declared boolean extension setting. When true it suppresses automatic
setup; a device-scoped setting shares this preference across projects. Unknown or nonboolean
keys fail extension validation. Disabling/removing an active setup contribution closes its view.
The host owns the dialog and focus trap: webviews render standalone content with their own
providers, without nested dialogs. Declare `placement.close` to let Skip/Finish close the calling
overlay; that capability cannot close another placement.

To support recovery, declare a command with the local ID `project-setup-status` in the same extension. Define it with `readOnly: true` and no parameters. Read the progress from the extension’s project storage. Return one of these strings.

- `new` opens setup for a newly created project, including a retry of its first opening.
- `started` also opens setup on reload or when returning to the project.
- `skipped` and `completed` prevent automatic opening.

A setup without this command keeps the new-project behavior. Older hosts do not call the command automatically.
**Open project setup** in the command palette or the contributing extension’s settings opens eligible views on demand, even after Skip or Finish. The host supplies
a close button even if the view fails to load. Leave space for it at the top right.
The extension owns progress and decides which step to show. Disabled or removed
extensions contribute no setup. The host advertises `project-setup.v1`.

## Dashboard commands and session ordering

The APIs in this section need extension API 0.4.0 or later. The feature flag commands need 0.6.6 or later.

Webviews with `commands.execute` can read installation flags with `workbenchCommands.readFeatureFlags` (`workbench.featureFlags.read`) and change them with `workbenchCommands.updateFeatureFlags` (`workbench.featureFlags.update`). Pass a nonempty subset of the booleans `teams_enabled` and `managed_extensions_enabled` to update. Both commands return the confirmed flags by default. Pass `{ includePending: true }` to the read command to preview changes being saved. Failed and unconfirmed writes are excluded from the preview. Subscribe to `viewDataEvents.featureFlagsChanged` (`view.feature-flags.changed`) to refresh the current project’s view after changes.

Dashboard webviews with `commands.execute` can use public `workbenchCommands` refs: `newConversation`, `openToolSearch`, `retryProjectSetup`, and `recentResources`. Pass the ref's `id` to the host capability. Commands run in the webview's selected project; stale project invocations are rejected. Setup retry uses the existing project setup service and returns only after it finishes. `recentResources` returns the five most recently opened resources in the selected project with their explicit navigation targets. It uses this device’s saved navigation activity, preserves resource ownership, and uses live built-in metadata and last-seen extension presentation refreshed by the normal view lifecycle. Removed or unavailable resources are omitted. Subscribe to `viewDataEvents.recentResourcesChanged` to refresh while a view remains open. These are dashboard commands, not server-side extension commands or CLI actions.

`ctx.sessions.query({ orderBy: "updated", limit: 5 })` returns the most recently updated conversations. Unlike `lastActivity`, this order uses only `updatedAt`, with descending IDs to break ties. Its cursor preserves that order across local and synced personal history.

### Sessions provider navigation

`sessionBrowser` and `sessionBrowserId` are implementation-free public refs for `pstdio.session-browser`. Use `sessionBrowser.pages.sessions` for browsing, `pages.session` with a canonical `pstdio` session resource for a full conversation, and `panels.conversation` for shared Side chat. `pages.compose` is the landing composer; `pages.draft` accepts a canonical `pstdio` session-draft resource. `views.conversation` and `views.list` let compatibility definitions use the same installed renderer without another chat or persistence owner. Missing or disabled providers use ordinary unavailable-target feedback.

`sessionBrowser.commands.create` accepts optional `workspaceId`, `harnessId`, `deviceId`, `side`, and `replace`. `commands.open` accepts a required `sessionId` plus optional `side` and `replace`. Use command refs through public command/navigation APIs; `replace` switches the invoking viewer and preserves its placement. These refs declare the provider contract. Installing the SDK does not install that provider.

The old `workbenchPages.sessions`, `session`, `newSession`, `sessionComposer`, `workbenchPanels.projectSession`, and `workbenchCommands.newConversation` refs remain at their original identities and are deprecated in favor of these provider refs. The adoption stage supplies thin legacy definitions; remove deprecated public refs only together in a breaking release.

Resource mutation commands can act on another provider's canonical resource. When the invoking resource matches the declared mutation type and resolved ID in the selected project, native optimistic previews and write serialization preserve that resource's identity. Without a matching subject, the command's own extension identity remains the default. This changes presentation ownership only; the command service still enforces its normal permissions and scope.

*Updated at: 2026-12-27*
