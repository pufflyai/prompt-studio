# @pstdio/sdk

## 0.54.0-nightly.20270101030212

_2027-01-01_

### Minor Changes

- a0e012a: Show when another participant is typing a new Activity comment or a thread reply.
- f1a22dd: Define an indexed data source once with `defineCollectionSource` and reuse it in commands, boards and tables.
- 9c01120: Fit more controls in a panel with `density: "compact"`. Text fields take `rows` and `hideLabel`, and one action can be `primary`.
- 9c01120: Define the layout of all nine native view kinds in extension JSX. Existing declarations retain their default layouts. Use isolated React entries for custom components with hooks and event handlers.
- 9c01120: Place a collection's saved views and filters in the same row as its actions with `Views`, `Filters` and `Spacer`, and mark the main action with `variant="primary"`. Saved views are now round, so they look different from tabs.
- da8fdf4: Build an extension view in one of two ways: `kind: "composed"` with Prompt Studio's components, such as `Table`, `Kanban`, `Controls` and `Panel`, or `kind: "webview"` for your own page. Rearrange a component by listing its parts, such as `Kanban.Toolbar` and `Kanban.Content`. Declare what a resource offers with `actions` on its resource kind, and add actions to sessions and workspaces with `extendResourceKind`. A status bar popover shows its view's title and buttons in a header.

  This replaces the built-in view kinds such as `kind: "kanban"`, `toolbarActions`, `rowActions`, `selectionActions`, `viewMenus`, `menus`, `menuSlots` and `defineSlot`. Installed extensions keep working. Change these declarations when you update an extension to this SDK.

- 978b051: Extensions can now join a specific running request with `steerIfRequestId`. Messages queue separately if a different turn is active. Standalone extension validation also supports toolbar commands supplied by another installed extension.
- f1f8f6e: Connect extensions to providers that use a browser and a device code for sign-in.
- 9c01120: Let a mode open its side panel as a floating window with `regionSettings.side.presentation`.
- 9c01120: Let a composed view float its buttons over the content instead of placing them in the header, with `toggle="floating"` on `Panel` and `placement="floating"` on `Action`. Panels that do not fit beside a narrow view now open over it.
- 88fa582: Browse and import conversations in harness settings and continue them in their original agents. Add a reusable Agent Client Protocol client for harness extensions.
- 9c01120: Leave an extension's app mode from anywhere. Clicking the project name returns to the last project page, and browser Back and Forward restore the mode of every entry instead of showing the app's layout without a page. Extensions can add their own back control with `workbenchCommands.leaveMode`.
- 9c01120: Show list attributes as plain text columns with `display: { kind: "text" }`, and make a row stand out with `emphasized`.
- 9c01120: Keep a webview and a controls view in step while a value changes. With `client.controls.live(view, onEdits)`, a webview receives each value someone drags or types in the controls view, and shows its own unsaved values there.
- 9c01120: An extension view can place `<Include view={…} />` above or below its body, so one panel can show a form and the resource's links together. The menus of a tab and of the current page list the resource's actions and the view's own actions. An empty list says "Nothing here yet".
- 73ef071: Declare an extension page with its route and one `view`. For sections inside a page, such as files and changes, put `<Tabs>` with a `<Tab>` for each section in that view. The search, filters, `Live` buttons and actions of the open section are in the same row as the tabs. The page's URL keeps the selected section, and a link can open one with `tab: "changes"`.

  This replaces `main` and `slots` in `definePage`, with their `presentation`, `cardinality`, `landing`, `fixedTabs` and `empty` settings. Put side panels in `<Panel side="right">`, or use `definePlacement` for a panel that stays across pages. A page param can no longer be named `tab`. Installed extensions keep working. Change these declarations when you update an extension to this SDK.

- 9c01120: Set the starting width and limits of a composed `Panel` with `size`.
- 73ef071: A panel that you declare with `definePlacement` now opens each item in its own tab: a preview until a person pins it. The `cardinality` setting of its `binding` is gone. For one panel that follows the selection on a page, put `<Panel>` in the page's view. Installed extensions keep working, and the setting in them no longer has an effect.

  You can drag the tab of an item onto Main when the extension has a page for that kind of item. Extensions no longer need to connect the two with `panelView`.

- 9c01120: Deprecate navigation trees that a page owns in the `content` slot, which replace the project navigation while that page is open. Own the rows with the mode, or show them inside the page's view. A panel that shows a tree has no button while the tree is empty, unless the panel opens by default. A panel that opens over a narrow view is as tall as its content.
- 9c01120: Compose actions and child panels directly with the view body. Keep extension controls out of tabs, breadcrumbs and header menus. Existing installed packages retain compatibility adapters.
- 7d306dd: Let extensions verify the current participant and check actions on shared team resources.
- 1ce4a9d: Share opt-in presence, temporary view state and short-lived events on a project resource.
- 9c01120: Let a mode show one header with `singleHeader`. It names the page, holds the page's buttons and panel switches, and keeps the resource's other actions in the page's menu.
- f4e24cc: Let chat views offer a suggested reply that Space fills in, and let extensions ask a model for a short text without creating a session.
- 2caf21a: Remove machine tokens, the notification inbox and concurrency limits. Migrate clients to paginated queries and extension API 0.7. Existing user extensions targeting 0.6.7 keep their manifests and data. Replace calls to removed APIs. The upgrade exports inbox history beside the database and discards machine credentials.
- ddd6b60: Remove the deprecated `lastCommand` webview prop in extension API 0.7. Command results stay with the caller. Use `client.events.subscribe` or `refreshOn` to refresh other views.

### Patch Changes

- 0ebe8cc: Give an extension's `Action` the placement `menu`, which lists it in the menu of its page or tab without a button.
- 9c01120: Extension views can place `<Activity />` above or below their body, so comments and changes sit under a document. Controls views can use a `tokens` field, which shows each entry, such as an email address, as a bubble. Menus and popovers have rounder corners. A side panel stays docked or floating when you hide and reopen it.
- 6ad5580: With the Teams flag on, a team owner can choose **Invite** in the Prompt Studio Cloud item to copy a link for several people. The invitation page opens the shared project in the app, which asks for sign-in and offers the download if needed. `pst teams invite-link --project` names the project that opens.
- 8f24b10: With the Teams flag on, you can subscribe to Cloud from the Prompt Studio Cloud item, if your Cloud service sells it. You choose how many seats to buy. After the payment, Prompt Studio finishes what you chose: syncing the project or sharing it with a new team. Inviting people needs a free seat, and you can add seats from the invite step. The Cloud settings show what you pay, and let you change the seats or cancel. `pst account billing` and `client.account.billing` do the same.
- 9c01120: Keep the valid actions and panels of a composed extension view when one is invalid, and name the invalid one. Ignore spaces and failed conditions between composed elements. Report misspelled view source options, unsupported conditions and unknown action icons.
- e7c0482: An extension's details page shows when its version was released. Installed extensions show the date of the installed release and available ones the date of the release you would install. Extensions from a folder or GitHub show no date. `api.extensions.release` reads the date of an installed release.
- 3877f7f: Sign in to a self-hosted Cloud deployment with GitHub from Cloud settings or `pst login --provider github`. Operators can restrict new GitHub sign-ins to active members of a GitHub organization or specific GitHub user IDs.
- bea2dd5: Allow extension views to request the project's default agent and model without restoring the last selection from a browser.
- 3a7a1ad: Use `pst` in CLI help and examples, accept short runtime settings and extension manifest fields, and open existing `pstdio://` resource links alongside `pst://` links.
- 96c5199: Recover pending Markdown edits on a fresh connection when the original text session closes before a save is acknowledged.
- 2629456: Describe pages with one view in the SDK README, instead of the page panels that they replace.
- 99820c3: Show a session's status as a tooltip on its icon in the Sidenav and resource lists, and read the status in plain words. Show navigation tooltips beside the panel to keep its rows visible.
- 2e9e7ee: Open status-bar popovers from keyboard shortcuts and links, add the Sessions widget flag, and remove the floating Side panel bubble. Status-bar items can show a label, an icon and a new-activity dot, and open a view in their popover. The Side panel shortcut now reopens the Side panel in Main fullscreen. Tree rows that save their own moves, such as pinned sessions, can be dragged out of their group and onto any panel, and those drops show at once. Date labels and empty-state rows are plain text instead of buttons.
- 3fe474c: You can move an existing project to a Cloud team with `pst projects share` or `account.moveProject`, and back to your own devices with `account.moveProject`. It keeps its history, files and agent sessions, and your other devices follow. `pst teams create --open-to-members` creates a team whose members can open all its projects.
- 6294ce9: Invite several people to a Cloud team with one link: `pst teams invite-link` or the `inviteLink` operation of `account.writeTeamMembership`. `--reset` stops earlier links.
- 3462cf4: `<Tree>` can load the rows under a row when someone opens it. Pass the loader as `loadChildren`.
- 16afb85: Use current workspace hooks and harnesses when a long-running Slack worker starts a session. On macOS and Linux, the local CLI can verify an active OpenCode shell without an invocation token in its environment.

## 0.53.0

_2026-12-18_

### Minor Changes

- d967aa9: Save collapsible swimlanes by a single-select field in each board view and move cards between lanes, columns and groups.
- 8fb9bec: Install extensions from GitHub or a folder, review replacements before installing, and use PSX for catalogue discovery and updates. SDK clients must request registry origins to browse PSX. Replace catalogue `ref` requests with a GitHub URL and reviewed commit.
- d967aa9: Let companion extensions add a compact lane to a native board.
- a4d5ba5: Let extensions discover and call enabled commands that share a typed contract, and refresh webview results when providers change.
- 72cce3d: Let extension editors show unsaved changes on their own workbench tabs.

### Patch Changes

- 283072c: Type # in chat or Activity to find a project resource and link it to the conversation when you send.

  Group resources by type and press Enter to select before sending. The # menu uses the same rows as resource search. Click a badge in the chat input to open the selected resource or read the skill instructions before sending. Chat keeps angle-bracket placeholders visible.

  Show up to 20 recent results per resource type in the palette and composer. Search by title or shorthand to find older items. Selected references stay with saved chat drafts. Activity handoffs include references from earlier replies and allow retrying failed links. Slash commands include project skills and available sign-in actions. Resource providers can return a continuation cursor.

- e1c89ee: Let extensions group settings in submenus under Project or Workbench, attach prefilled commands to individual groups and show model controls only when needed. Keep credential fields inside the settings form.
- 1a3f27f: Open Prompt Studio links to other projects from chat and extension views. Extension views can pass `/projects/…` dashboard paths and `pst://` resource links to `client.navigation.open({ kind: "href" })`; the app switches to the linked project and Back returns to the source.
- 355a010: Desktop notifications start on and silent for questions, approvals and completed or failed agent sessions. Choose Never in notification settings to turn them off. Allow individual extensions to request alerts for their own resources with `ctx.notifications.desktop`.
- 607cc29: Expose the local device identity to extensions without reading workspace limits.
- 2999efe: Keep error causes and source locations in rotating local logs and export a redacted diagnostics ZIP from the CLI or desktop.
- 8cbfa56: Open installed extensions without waiting for the online marketplace.
- 17aa2b7: Open `pst://` resource links from chat or another app. The desktop app switches to the linked project, even when starting up.
- 34fda5a: Allow extensions to link web resources to tickets, sessions and other resources and open them directly in the browser. Show status icons and an up-right arrow for external links. Refresh live statuses in visible views, the link picker and the command palette. Show resources on a single line in the command palette.
  Group saved links by resource type and support collapsible groups that start open and remember their state after refresh.
  Match linked session icons to the current session status across resource views.
- 02bd682: Reuse unchanged published installations when switching back from a checkout and group older copies in Extensions and Upgrade All.
- ab162a5: Manage scheduled tasks in Settings → Project → Automations. Appearance no longer has a global related-resource switch. Project deletion actions now use danger alerts. Use the same settings rows, visible descriptions and labeled controls across app and extension preferences. Open extension preferences in Settings from the new Configure button and let custom editors declare which fields they handle.
- 05b9913: Manage each extension’s environment access in **Settings → Project → Environment access**. Extensions can bind a maintenance schedule to the device saved in a project record with `deviceRecordKey`, so it keeps running when Cloud sync status is unavailable.

## 0.52.0

_2026-12-15_

### Minor Changes

- b000b8d: Expose bounded saved-history search and source excerpts with scoped continuation and explicit unavailable coverage.
- 34dc781: Export extensions as ZIP files from extension details or the CLI, and simplify rename dialogs with a full-width name input and Save action.
- f5d6c2d: Extension views can save a choice that stays on one device. `client.preferences.set(name, value, { scope: "device" })` stores the value for the active project on this device only, so view state such as a canvas camera or zoom no longer follows you to other devices.
- 3f4a115: Add bounded collection for extension-owned assets whose references the host can prove are unreachable.
- 404d702: Keep extension reads and confirmed quit responsive when a running command delays an index update. Expose the oldest pending extension refresh in runtime diagnostics.
- 53a8841: Install an extension from a folder with Choose folder, or link a shared folder, such as one in OneDrive, so its changes arrive as updates.
- 0b1db2a: Add device-local private extension storage and require owner settlement before project sharing.
- 9b11ae4: Choose a Prompt Studio Cloud deployment for this device with `pst cloud-deployment`. The SDK exposes the selected deployment and lets extension commands use the signed-in Cloud account for workspace requests.
- 5112c38: Recover keyed session submissions with durable receipts and request-correlated results.
- f02ee17: Prepare optional extension-pack membership and registry-origin discovery contracts for PSX installation.

### Patch Changes

- d203c27: Add optional placement before or after a target to native chat queue move actions.
- 573b037: Move feature switches from Settings to the Prompt Studio Dev status bar widget, hide Teams and Managed Extensions by default, and expose workbench commands to read and update flags.
- 8c9e878: Allow extensions to declare fixed HTTP endpoints so users can connect by entering an API token. Display four asterisks for saved tokens on those connections.
- c610666: Keep the "No harness available" warning for harnesses that are missing or not installed, but hide it while a slow or restarting backend leaves the availability check unanswered.
- 07efc71: Deprecate the unused restricted-session declarations. Use normal session submissions and bounded history for ordinary reviews.
- 005ae81: Let Activity hand-ins and reviews omit the Git revision, so projects without Git can hand in and review work.

  Reply to individual Activity review findings and resolve each discussion after addressing it.

- 2c7f231: Let native chat hide response activity between turns while keeping Stop and follow-ups available.
- b000b8d: Allow session submissions to atomically guard several extension records before admitting new work.
- 6db978d: Remove the session instruction API from nightly and preview builds. Extensions can write AGENTS.md in their own workspace and submit tasks with its workspace ID. Upgrades keep session history and receipts. Pending work that depends on retired host instructions fails so it cannot run without them.
- 2868c36: Let extension navigation entries show a New activity dot when their resources have unseen changes.
- 5b1ed24: Allow project Settings forms to request masked credential fields and validate changes before Prompt Studio grants access. Save credentials in the host credential manager. Keep unsaved settings paired with their original revisions across refreshes.
- cf26cf7: Expose host-verified owner, session request and automation identities to extension commands.

## 0.51.0

_2026-12-08_

### Patch Changes

- dcb9205: Let conversation observers receive transcript and run updates across turns on the shared stream.
- fc6277e: Remove Cloud folder copies, `.pstignore` and the `pst projects folder` commands. Cloud syncs project data and `.pstdio` files only, and leaves `node_modules`, `.git`, `.DS_Store` and `Thumbs.db` on each device. Opening a Cloud project on another computer now clones its git remote or starts an empty folder, which also works on Windows. If you relied on a folder copy, restore it with your current version before you update: this version can no longer read it and deletes its local cache. The SDK folder copy methods are deprecated and always reject.
- c2384ff: Allow retained extension webviews to finish loading in the background when navigating to another page.
- 46de84d: Keep the workbench responsive when sessions change by invalidating scoped queries without scanning the whole query cache.
- 7bba403: Report the exact commit when merging a workspace and keep cleanup and merge hook failures separate. The workspace provider removes verified merged checkouts without forcing deletion.

## 0.50.1

_2026-12-03_

### Patch Changes

- 7ea57b8: Opening a Cloud project on another device asks where its files go. Download (or Open, for a project that already downloaded) creates that folder, suggested as `~/Projects/<name>`, and restores another device's folder copy there, or clones the project's git remote, or starts it empty. `account.downloadCloudProject(id, { folder })` takes the same choice.
- d646745: Preserve offline edits when another device moves a collection. Collection indexes can include both record addresses during a migration.
- b27556e: The shared session stream now notices when its connection stops responding. If no event or heartbeat arrives for 30 seconds, subscribers receive an error and can reconnect instead of waiting silently.
- 9810508: Let status-bar widgets and their popovers follow the active mode, page, and content view through the optional `statusBarContext` host prop.
- 1f1f959: Show the page breadcrumb above a separate tab tray on tabbed pages.

  Allow a page to keep Main limited to its declared static tabs.

## 0.50.0

_2026-11-30_

### Minor Changes

- eebf28f: Let extension connections use browser sign-in and keep authorized REST and MCP reads available to scheduled commands.

### Patch Changes

- 4fc73d1: Show OAuth connections in extension settings so project members can connect, reconnect, and disconnect in their browser.

  Allow extension connection checks to send protocol headers such as an API version.

- a8697b6: Keep a late cursor reply from showing a connection error after reopening a Markdown editor.
- 5011c17: Update note checkboxes immediately, use Enter to toggle a focused checkbox, and hide floating Side Panel resize handles during snap drags. Allow a standalone resource page to reuse its viewer when switching resources.
- 3501bae: Reconcile a panel’s first invalidated data read promptly while keeping repeated background reads bounded.

## 0.49.0

_2026-11-29_

### Minor Changes

- 4ce70b9: Sign in to Prompt Studio Cloud with a personal Microsoft account or a work or school account using the SDK or CLI.
- 43f79ed: Create a team and sync its first project across your computers.
- bb732e9: Add outcome-aware device saves and live resource actions in native document menus.
- d7407f0: Move the extension API to 0.6: issue automation tokens with independent retry histories and allow explicit device or project credential scope. Revoke a saved global or shared sign-in by origin through the SDK.
- 1c8b09a: Expose scoped Markdown plugins and selection toolbar slots, preserve captured editor context for contributed commands, and let Activity own a minimal anchored comment input and independent inline thread replies. Add a native unsent session draft action that preserves existing browser draft isolation.
- aa1d78b: Add desktop team invitation codes, full project-member capabilities and owner-managed extension policies to the public account APIs.
- aa1d78b: Invite people to Cloud teams, inspect incoming links, and manage team membership.
- 9867397: Keep one unsent draft per conversation, without restore prompts. The draft survives switching conversations, reloading and, in the desktop app, restarting. A failed send puts its text back in the box.

  Native chat no longer synchronizes or recovers saved drafts. Failure-input delivery through `recoverDraft` remains supported; `draftClientId` routes it only to the invoking native owner. `ChatDraft.recovered`, `browserDraft.acknowledgeRecovery`, `legacySessionDraft` are removed. Declare `browserDraft: {}` to let the host keep the draft. Extensions that still declare `legacySessionDraft` or `acknowledgeRecovery` keep loading; those fields are ignored.

- 47960a3: Keep view controls and resource menus with their live page or tab, support movable menu headers and bottom menu presets, and align web app headers with desktop. Add the public header-view contract and TextPen icon for extension consumers.
- 6d70a09: Navigate conversation turns and identify attributed messages by sender.
- aa1d78b: Grant and revoke a member’s Cloud team project access. Rotate shared keys when access ends.
- 026e2e3: Show settings, notification changes, resource changes, and collection edits immediately across views. Keep failed and uncertain drafts available through System activity.
- dab0dc1: Add global host-managed extension connections shared across local projects and support localized static parameter choices.
- aa1d78b: Offer and accept ownership of a Cloud team without changing project grants.
- 1c8b09a: Expose live workbench context to agents, preview resource links beside their source, add Markdown Find and passage discussions, manage nested navigation visibility with eye buttons, preserve navigation fonts, open selected conversations at the latest message, and recover compatible extension upgrades without losing local files.

  Tell extension settings editors when Reset discards their pending changes so inline fields can clear their drafts.

### Patch Changes

- d51d8c5: Let native chat providers opt into browser-local drafts through additive extension API 0.5.1 while preserving existing provider-managed persistence. Acknowledge recovered input only after every body is saved in durable browser storage.
- be73848: Extensions can list host environment variable names in `pstdio.processEnvironment` and pass a granted value to one child with `envFromHost` on `ctx.process.run`, `runOrThrow` and `spawnDetached`. You allow names per project and extension source in the extension's details or with `pst extensions permissions`; changed source needs a new grant, and revoking stops the children that received the value. The host no longer reads `PSTDIO_EXTENSION_PROCESS_ENV`.
- 323ad8f: Extensions can start a host-owned child with `ctx.process.spawn` and talk to it while it runs: write its stdin, stream its stdout and stderr, and kill it. The child belongs to the call or to the enabled extension, runs on the selected workspace, and goes through a remote workspace provider's new `spawn` method when the workspace is remote. Harnesses can read files on a session's workspace with `ctx.targetFiles.readText`. Both work in the process runtime.
- dadd665: Add `ctx.diagnostics.capture`, which lets first-party extensions profile the Prompt Studio API process and trace its runtime operations from their backend workers.
- b546a6f: A native command that fails after it started puts its text and files back in the composer again, ahead of anything typed since. The `recoverDraft` chat stream event stays and now only returns that input; there is no restore prompt. The opaque `draftClientId` parameter routes failed input only to the invoking retained native owner, including its reconnects and authorized new-session replacement.

## 0.48.0

_2026-11-21_

### Minor Changes

- a1eb6ac: Add opt-in resource Activity with synced discussions, confirmed agent handoffs, evidence attachments, and revision-bound work outcomes.
- 1b443d1: Let extensions number up to 100 resources of one kind in one call with `ctx.resources.allocateMany`, and keep numbering fast in projects with hundreds of numbered resources.
- 2456a14: Keep collection views bounded by default with indexed queries, global summaries and resource-safe paging. Hold column-action refreshes until their writes finish, retain loaded views during reconciliation, and yield repeated background queries without delaying required reads. Batch native text metadata during bulk property saves, and reconcile unchanged extension notifications without repeatedly restarting installation.

  Support complete-record root projections and derived root conditions for record key indexes, retaining the same typed values in native and in-memory queries.

- 3d9dfbc: Expose Cloud project download, device removal, and permanent deletion through the public SDK and CLI. Confirm destructive actions explicitly and use deletion receipts to follow cleanup.
- 225fe6c: Show public and locally maintained extension sources, scope resource Activity to owning documents, and preserve grouped tree pagination.
- bedb8ee: Let extensions download generated files through the host and register view-scoped actions in native resource menus, while preserving sandbox permissions and captured resource ownership.

  Allow live resource actions to supply a bounded choice group and update its selected value without cancelling an accepted callback.

  Preserve entry stylesheets in batched webview preparation so installed extensions load their icon fonts, and rebuild incompatible prepared revisions after host upgrades.

- 3b41d41: Use shorter first-party extension identities while preserving historical commands, project data, saved views and encrypted sync streams.

  Remove extension-defined global CLI shortcuts and the `globalAliases` SDK option. Use publisher-qualified commands; historical namespace migration paths remain available.

- aff0cbb: Let extensions move a deprecated storage collection to records in one migration step with `migration.moveCollection`. Text history and editor bindings move with each item, old-format writes reach the moved records, and record indexes can select records by `keyPrefix`.
- 15029c2: Allow performance tools to highlight React renders in the current workbench window.
- 2ec885f: Support movable resource pages, destination-aware navigation and Side resource previews with one Main header.
- 3a1c8b6: Expose synced project composition and configured resource opening through public SDK and CLI APIs; allow navigation trees to share an optional foreign view.
- cca9b29: Wait for supervisor quota resets and optionally restart limit-stopped conversations after a 15-second buffer, using durable delayed automation.
- c355ec2: Allow Kanban and resource-list providers to return current filter fields and options for saved-view validation without loading rows.
- 95f860c: Let resource owners supply live icons, semantic colors, and accessible labels across Workbench.
- 3b50550: Show image thumbnails in data table columns, sub-group resource lists with children nested to any depth, and add tags to tree rows.
- c795b8f: Retain readonly account, performance and preference queries across webview recreation, cancel optional read memberships independently, persist accepted preference choices in order, and support controlled diff selection and tree-row observation lifetimes.
- 1dea002: Show a dot beside sessions with new replies or requests for input since the last visit. Resource extensions can define which changes count and use the same workbench indicator.
- fa0e4af: Add native action bars with saved item order and dock-aware layout, plus compact draggable status widgets with saved alignment.

### Patch Changes

- e4c6d26: Type `_` and `?` in the file editor without opening Keyboard shortcuts. Keyboard shortcuts now opens with Mod+/, and direct shortcuts can no longer use keys that type text.
- 69efa88: Recover stalled Cloud sources safely and show source phases and named file transfer activity.
- 428996f: Show workspace providers in the extension contribution inventory.
- 84b0ca6: Pass the session's approval channel to harnesses on a session's first turn, not only when it resumes. `HarnessStartInput.approvals` is now part of the start input; older hosts pass it only on resume, so treat it as optional.
- 1e22f30: Keep edits a device makes to items it moved itself when another device's move of the same collection wins. The edit is saved again on the item, so the winning move carries it. The in-memory test storage now forwards partly skipped saves as well.
- 01bceb8: Open selected collaborative documents in one admission request and support indexed alternate orders and maintained group counts for paged views.
- ccae1c5: Observe workspace files, expose Git-ignore decorations, and retain expanded tree rows while selection refreshes, and let extension commands use the host delete confirmation.
- 4aeb490: Show extension authors and project scope, with Enabled extensions grouped separately from Installed.
- 4b24eef: Add bounded collection pages, relationship selection, requested sort order, numeric summaries and canonical Markdown title query fields.
- e56ea7b: Reuse unchanged memory storage projections while preserving independent values for every reader.
- a0adbef: Keep extension work bounded with collection-scoped indexes, indexed batch reads and conditional field saves, object-key selection, distinct related-resource pages, scoped workspace queries, and paged local and remote session history.
- a2e8cbb: Recover dropped page requests silently while retaining loaded content.

## 0.47.0

_2026-11-12_

### Minor Changes

- 9c44404: Expose accurate Cloud document progress and persistent sign-in recovery through the public SDK.
- 826dc74: Announce account status changes, including sign-in recovery, through `accountEvents.changed`, and include session history in Cloud sync progress.
- def61ff: Expose native Cloud sign-in progress and cancel replaced browser requests across all views.
- f917d92: Support resource-group context menus and content-sized page dialogs with shared headers and form actions.
- b1d2971: Run signed device actions and continue sessions across online Cloud devices.
- dec410f: Add message actions, SDK support, and a CLI command to fork conversations through a selected agent reply.
- 2f798b7: Let extensions offer a setup view for new projects and install catalog extensions for their project with `ctx.extensions`. New projects enable only the configured defaults.
- d9e7781: Preserve received collection edits and check which source may upgrade shared data.
- e92609e: Keep loaded tools and project state stable with scoped queries, shared editing and precise refresh lifetimes.
- 7516ff7: Let extensions display grouped resource lists with nested children and shared saved views.
- 29f08d1: Let extensions declare native conversations with immediate composers and scoped data, draft, and action bindings.
- e68fb45: Let extensions use public dashboard commands for conversations, tools, setup recovery, and recently opened resources, with exact update-time conversation queries.
- 0edb970: Share declared Markdown sources live across devices with durable offline edits and transient cursors.
- 672868b: Deliver queued replies to an agent whose turn has ended while its background tasks keep running. Harnesses report these turns through the new optional `HarnessStartInput.turns` channel.
- bc02ae4: Allow paged tables and boards to request up to 500 rows per page, expose `initialPageSize` for paged boards, and keep kanban columns and lists fully mounted below 50 entries.
- d7f4af9: Add device-local active workspace limits and expose live capacity through the SDK.
- 1fbd110: Let installed workspace providers discover and validate project-specific choices before allocation and prepare owned local directories with scoped process execution before readiness.
- 403ed4c: Let installed extensions offer native terminal views with scoped workspace admission and presentation-owned PTY cleanup.
- 29f08d1: Add an optional native chat workspace hub binding for existing workspace/device selection, setup status and diff information. Reuse compact workspace menus, retain existing-session-only opening and keep global workspace creation separate. Resolve harness selection icons from their exact installed extension source and make attachment upload an accessible Paperclip action. Use messages-circle for Sessions extension/collection identity and message-circle for individual sessions and the bubble.

  Keep native authentication setup exclusive with empty content while preserving history and quiet discovery. Retain message-level fork explanations for unsupported local harnesses.

- 14e4de7: Add resumable API and CLI imports for exported session history, preserving dates, messages and attachments while skipping previous imports.
- be09ff4: Apply records in relay order with atomic conditional outcomes, explicit collaborative text and paged logs; settle local saves before first Cloud join.
- 184e167: Restore a cloud project's folder from another device's copy into a new folder, with verified no-replace publication, separate capture, download and restore progress, and `pst projects folder` commands.
- a44375d: Retain finite command query results across recreated webviews with scoped freshness, bounded retention and shared cancellation ownership.
- 7552937: Signing out of Cloud now ends sync on the device, and a device that returns after signing out or going offline never overrides changes made on devices that stayed in sync. Unsent saves stay bounded, large returns wait for review, and `account.projectSyncStatus` reports changes held or replaced, with `account.resolveReturnedChanges` to apply, discard or dismiss them. `pst projects returned-changes <project> [apply|discard|dismiss]` lists and resolves them from the command line. Breaking: devices on earlier releases cannot read saves from this release. Such a device stops receiving a project's changes at the first new save, retrying it on every sync, until it updates. Update every device of an account together.
- 3658216: Add inline sparkline and bar-chart table cells with saved row-height choices.
- 39796d3: Let extensions browse workspace files, rename workspaces, review changes, read device capacity and retain native file, tree and terminal interactions through scoped host services.
- ce1af65: Load tree sections and child collections automatically while scrolling through bounded cursor pages.
- 121c013: Let extensions present single-view pages in host modals with scoped resources and parameters while preserving the current page. Numeric controls can follow an enabling boolean control without losing their value.

### Patch Changes

- 61473a4: Support extension-owned SVG icons and searchable full IDs with a Tool Case fallback while preserving servicing sources for unlisted downloads.

  Keep keyboard toggles on the extension list, constrain long identities beside actions, and warn with a fallback for invalid optional SVG icons while bounding asset reads and publication at 256 KiB.

- efb7ac9: Keep React query observers safe when their authority retires before subscription.
- f899484: Keep native-document observations on the shared event connection and handle native cancellation safely so retained resources cannot block project tools.
- 5c3b786: Allow extension commands to copy text results in the dashboard while preserving the browser's user gesture.
- 33e54fd: Resolve linked resources through their owners in batches and keep card badge activation separate from ticket gestures.
- 69a70df: Use public text sessions for legacy Markdown and retain correct editor presence across delayed lifecycle replies. Retain native and installed recovery views through resource removal and allow explicit closure after the person has recovered their text.

  Stop cancelled Cloud transports locally while draining their admitted synchronization work.

  Preserve each retained Markdown view’s scroll and private recovery while releasing its previous public session before a successor opens.

- 691b9ed: Bound tool results to 256 KiB and coalesce pending chat updates while preserving history recovery.
- d02b393: Pin React and React DOM dependencies and peer dependencies to exactly 19.2.4.
- 630f667: Keep navigation responsive while text editors are open by sharing their live connection.
- 29f08d1: Preserve native chat queue settings, session forks, optional working folders, remote device controls, authentication channels, workspace links and durable legacy draft transfer for independently installed Sessions views. Keep dependent command pickers open, focused and keyboard-accessible while their options refresh, and apply command destination-page hints only to their captured Main viewer. Preserve live, virtualized resource-argument search with accessible status and captured command context. Send large native chat events as bounded stream frames and publish them atomically without interrupting visible history or newer local work. Recover unacknowledged native drafts after immediate reload and preserve newer work across owner replacement.

  Expose the existing pure session message patch reducer through the SDK so backend native-chat providers can omit UI runtime dependencies, preserving the UI export and prompt animation identity.

- 29f08d1: Allow navigation trees to explicitly wait for an absent external owner extension.
- 7aeeddf: Reject unavailable workspace providers before saving new workspaces, and allow explicit forgetting of orphaned remote workspace records without deleting remote resources.
- 66a040e: Keep text observation failures through delayed delivery. Upgrade @pstdio/sdk and pstdio together because shared text subscriptions require the matching server.
- 4157ced: Keep shared Markdown typing responsive by batching background publication, distinguishing unchanged receipts from incoming edits, reusing source analysis, preserving input-owned undo groups, and avoiding unchanged workbench refreshes and inactive link-editor work.
- f4a6a39: Expose optional connected-device identity on text participants while preserving each editor cursor's ID.
- fd35161: Open Extensions between Help and Settings with Tool Case, fixed page headers and detail tabs, and nested extension detail navigation.

## 0.46.0

_2026-10-31_

### Minor Changes

- 187bede: Restore a cloud project, or one extension in it, to a recovery point from the last hour, 12 hours or day with `pst projects restore`.
- 4f3928b: Store each extension record in its own document so saves stay fast and memory stays bounded in large projects.
- 65d36f4: Control Cloud early access per account and expose relay feature grants in account status.
- 17e518d: Get your cloud projects back on a new or reset device after signing in, and give a project its folder later by cloning its git remote or choosing a checkout.
- 1d59445: Show closable tabs, page-scoped headers, compact tab cards with explicit creation actions, freely movable and pinnable tabs, and collection tab restoration across navigation.
- c938135: Add deterministic initial order positions for storage migrations.
- 3cac00c: Preserve startup performance evidence and export saved recordings for benchmarks.
- 85a84ff: Keep pages and reusable viewers independent, derive headers from page presentation, and preserve navigation and focus.
- 7116e1b: Let collection badges open panels and other navigation actions.
- 85a84ff: Support independent resource viewers in tabbed collections and safe replacement from resource-free landing pages.
- 34f8998: Expose device-owned performance captures, recording exports, and Developer settings controls.
- dd5f406: Add optional bounded table and board queries with indexed page navigation and aggregate counts.
- 714def5: Expose native harness account status and /login and /logout commands, with session setup states for missing harnesses and required sign-in.
- def084b: Add indexed record pages, aggregates and batch reads without hydrating owner documents, with safe runtime index activation and recovery of stale record and resource projections.
- ec820b7: Use hosted Cloud login by default while preserving self-hosted account service overrides.
- c37aad4: Version core extensions independently, store extension data under full `<publisher>.<name>` IDs where each extension starts fresh, and add opt-in PSX registry installs.
- 85a84ff: Preserve each viewer's navigation context and prevent stale actions from crossing project or deletion boundaries.
- 4212050: Add shared keyboard actions, global panel/fullscreen toggles, Ctrl+Tab and numbered tab selection, automatic exit after completed actions, and a grouped palette reference with one default shortcut per action.
- 961fa89: Refuse extension storage records over 256 KiB and commits over 4 MiB, and export `storageLimits` and `isStorageLimitError`; this moves the extension API to 0.3.0, so store large content as files.
- 9f0140e: Add explicit CLI live steering with guarded delivery and no automatic queue fallback.
- 35226d1: Let extension status items open detail views in a host popover.
- 85a84ff: Support page-owned Main content, non-rendering page groups, and independent panel views with mode-owned fullscreen policy.

### Patch Changes

- 8271995: Prepare local folders and restore synced files when opening cloud projects on a new machine.
- 4a7e459: Allow cards to move between every board column and remove drag permission settings.
- a5aaf39: Expose full project session controls, conversation streaming, approvals, attachments, and native commands to extensions.
- b393779: Hold Alt to preview keyboard shortcuts, select numbered tabs without entering shortcut mode, add G → H for Home, show Mod+P on Search, deprecate the Help shortcut layer, and stop looking up shortcuts while typing plain keys.
- 08d82a4: Publish SDK API metadata and support SDK/UI previews without a host release.
- 8729077: Keep host-required extensions enabled across projects and add app-wide panels with device settings.

## 0.45.0

_2026-10-22_

### Minor Changes

- 9a6b0d2: Merge extension data locally with durable CRDT documents and history-independent saves.
- 57ac840: Let extensions read the Cloud account, devices and each project's sync status, and sign in, sign out or change which projects sync.
- c29a2bf: Release unused session resources after thirty minutes while preserving open tabs and active work.
- a4145c6: Read workspaces, sessions, and full transcripts from your other devices through encrypted private project data, and preserve updates while sync streams initialize.
- c1c9533: Log in once with Google to make a computer a device that syncs every cloud project, and manage devices with `pst devices`.
- d15c674: Allow navigation section structure to render before fetching contents and Kanban rows to navigate through declared page targets.
- 107c9e0: Add Windows drive selection to the folder picker and expose runtime drive discovery through the SDK.
- 9286f4a: Share harness controls and native resource actions with webviews and preserve popover keyboard focus.
- e7f8c90: Enforce independent mode panel permissions and share accessible panel controls across hosts.
- da5f884: Add a two-device storage test helper with automatic merging and replaced-value reports.

### Patch Changes

- d63201a: Allow panel placement changes with valid move actions and clear insertion targets, and pin tabs dropped onto closed panels.
- 77fb351: Add `client.linkIcons.get(url)` to read a web page's site icon.
- b7a29c2: Share open-tab inventory without retaining replaced default pages, save only customized layouts, index idle deadlines, cache session lists by their source tables, and stop retrying rejected retention claims while cleaning up lost responses.
- 00d29f9: Keep offline resource numbers unique and preserve earlier numbers as aliases.
- 2e021e3: Share local document edits across extension views before saving finishes.
- dff61b6: Report each storage save's sync `state`, make `expectedRevision` optional on `records.commit`, and deprecate the storage conflict members.
- a2df0cb: Add shared compact prefixed IDs, stable migration IDs, and device-unique order positions.

## 0.44.0

_2026-10-18_

### Minor Changes

- 64aff9e: Move allocated files to publisher-isolated extension storage in extension API 0.2.
- e0d2a76: Add resource-owned related tabs with mode-scoped panels, remembered closures, temporary automatic reveal, pin-on-drop retention, and qualified activity-ordered session queries
- bcb38f8: Add linked count badges and restore document breadcrumb ancestry through owner resource resolution.
- e419d9d: Add virtual board rendering, complete move callbacks, and schema-only view refresh.
- 6655795: Add extension-owned data migration versions and scoped access to retained legacy records.
- e2b23f5: Add typed page params and persist extension-owned webview preferences on the server.
- 0b86513: Add labeled resource menu sections and disabled action contracts.
- 39d5ddf: Add durable grouped storage with guarded saves, retained conflicts, and public SDK access.
- 0325001: Add shared session rename, archive, and guarded deletion actions with synced navigation and public SDK support.
- 26bb359: Add stable workbench bindings and isolate local runtime identities, connections, and caches.
- bc13b78: Add resumable verified asset storage with streaming uploads and retained immutable versions.
- 4b3c6cb: Place native extension controls in their Settings tab, save rapid edits in order, preserve status colors, and validate resource links against the enabled extension owner.
- 7572b09: Repair extension logging, lifecycle events, webview context, test helpers, and notification snoozing; remove APIs deprecated in 0.43.1 with replacements listed in the extension API 0.2.0 migration guide.

### Patch Changes

- d6c34a7: Unify notification status changes across extension commands and HTTP clients.
- afe5fe6: Add typed webview settings deletion to restore declared fallbacks.
- fe37abf: Translate localized extension parameter guidance in CLI help.
- 3e37198: Share camelCase session and workspace fields across commands and SDK clients.
- 31693f4: Deprecate filesystem hook contexts and the repository file guard while retaining pure helpers.
- 3157d46: Let resource owners open claimed file paths and show resource bubbles in rich messages.
- fc9a05f: Keep the storage passed to `makeCommandContext` so tests that patch it or pass a whole storage override reach the command again.
- a87809d: Deprecate historical workspace archive operations in favor of delete.
- 19c042b: Preserve complete command outcomes and share cancellable chunk streams across webviews, SDK and CLI.
- 83a7e7a: Preserve serialized command failure messages when no reason is available.
- 759265f: Add paged session queries and cancellable SDK iteration.
- be6e8ed: Make resource link mutations atomic and consistent across extension APIs.
- 4b3c6cb: Expose execution exit evidence and guard automatic session continuation against changed runs.
- 121db2c: Use typed dashboard requests and report the supported public SDK surface.
- cf0dd46: Add typed webview clients, shared host context, structured errors and event-driven query refresh.
- 0ea0e49: Add paged resource queries and camelCase client contracts with 0.44 compatibility aliases.
- 83d67ff: Let extension tree rows show a tooltip anywhere on the row with the new `tooltip` field, such as a file's full path.

## 0.43.1

_2026-10-13_

## 0.43.0

_2026-10-12_

### Minor Changes

- 0851ba5: Add paged session queries, shared filters, harness details and saved token totals.
- 98b1708: Let extensions watch artifact mounts with `watch: true` and refresh views and hooks through `artifactChanged(mount)` when files change outside the mount API.
- c0a8d81: Add the `Attachments` harness capability, list harness capabilities in agent info, and hide the model menu for harnesses without models.

### Patch Changes

- ec9f15f: Advance the extension API to 0.1.3 for workflow status deprecations after the 0.1.2 release.
- a4c23ad: Add native research agent controls, channel pauses, and manual Social radar sessions.
- c46643f: Show the Machine tokens settings only after you turn on Machine tokens in Experimental → Beta features.
- 357240c: Deprecate workflow status APIs in favor of extension-owned commands, settings panels, and query-owned enums.

## 0.42.0

_2026-10-10_

### Minor Changes

- 72a70c7: Add typed command streams with shared transport and cancellation for webviews, SDK clients, and the CLI.
- 184548f: Expose the shared collection view header and filters; let extensions manage project saved views.
- d8d669f: Install and validate extensions on the API host through one shared CLI, SDK, and dashboard route.
- 73ed54c: Add complete queued request editing with recovery after dispatch and notices that clear on draft edits, atomic combining, native steering contracts, and spaced delete icon buttons; hide unsupported send-now targets and isolate packaged migration extraction between hosts.
- 59dbcbb: Expose owner-handled resource drops with immediate previews and placement feedback, preserve identities and scopes within sortable navigation, and show selected panel resources and their actions in breadcrumbs, and support confirmed resource removals and optimistic renames across host UI surfaces, and retain loaded tab titles and actions during refresh.

### Patch Changes

- f486e8e: Show why a harness is unavailable, such as a missing or too-old agent CLI, in the harness menu, `pst agents list` and the agents API.
- 5d47dfb: Add shared resource linking controls with owner search, live updates, and unavailable destinations.

## 0.41.0

_2026-10-08_

### Minor Changes

- bd5df55: Boards and data tables, including built-in Workspaces, share search, a value-first filter picker with shared Value panels, full-width Apply filter buttons, persistent multiselect selection and footer actions, readable editable bubbles, compact icons and checkboxes, advanced AND/OR bubbles, boolean predicates, one sort in Display, and project-scoped saved views with layers-plus creation and grouped context actions; collections use one toolbar Filter action and show feedback when filters hide every item and no columns or group rows remain visible and data tables use pagination without a filtered-row summary; popovers stay anchored, use subtle borders, and avoid separator overflow; filter pickers are taller and constrain their height to the viewport, date editors use one exact-date Value field, scalar filter panels use full-width parameter fields and borderless text bubbles, view menus omit default actions, and columns can disable filtering, including Workspaces Diff.
- 3d8fcbd: Expose native harness commands, slash completion, and provider-owned composer tags with status indicators and actions.
- 1fd5b6d: Add project-scoped resource links through the SDK, HTTP, and CLI with owner policies and legacy anchor migration.
- 54f25c0: Replace `client.runtime.provisionBrowserSession()` with `client.runtime.createBrowserLogin()`, which returns a single-use browser login link.
- e47a873: Add movable workbench tabs, subtle panel drop feedback, grouped context actions, destination-aware Add, layout reset, and session rename while preserving live views and page ownership.
- 1ff0825: Open chat file references through canonical document routes with source positions and workspace file links.

### Patch Changes

- 657dab6: Sessions that extensions start now use the model options they pass in `harness.params`, on top of the project's harness defaults.
- a2d2800: Deprecate workspace archive APIs in favor of deletion.
- ba05dcb: Show backend connection loss in the status bar, retain loaded navigation, and reconnect stalled sync streams.
- 8d68e16: Let string extension settings load their dropdown choices from a command with the new `options` field in extension API 0.1.2.
- 7691e04: Share one terminal session contract and one contribution id rule: the SDK exports `contributionRefId`, `commandRefId` and the renderer terminal types, and `@pstdio/ui`, `@pstdio/workbench` and the host use them instead of copies.
- 7aaf64e: Remove the manual skill "Update" action and the `outdated` and `outdated_agents` skill fields, because agent skill folders now follow the extension source automatically.

## 0.40.0

_2026-10-02_

### Minor Changes

- ff2a1b5: Give harnesses a host question channel, so a session that is waiting for the person shows the waiting state instead of looking finished.
- d717a51: Add correlated question responses and optional live harness replies.

### Patch Changes

- 76c5326: Add scoped harness worker cleanup on extension reload, disablement, and host shutdown, through the new optional `HarnessProvider.dispose` callback in extension API 0.1.1.

## 0.39.0

_2026-09-30_

### Minor Changes

- 266e1fd: Version the extension API with semver starting at 0.1.0, so extensions declaring a caret range such as `^0.1.0` keep loading across additive host releases.
- c223ff9: Add native view toolbar actions and command-backed parameter choices.
- c2992ff: Share saved board views and defaults across project clients and agents.
- 2177594: Open chats share one session stream connection, so they no longer use up the browser's connections and stall other views.
- 1135bca: Resource kinds can name a `resolve` command, so an open page shows the resource's current title, icon, and menus after its data changes.

## 0.38.0

_2026-09-29_

### Minor Changes

- 2c33616: Add a `workspace` command param that lets users pick a workspace type and its fields, such as the base branch, like in Create workspace.

## 0.37.0

_2026-09-29_

### Minor Changes

- d0b80f6: Add declared clipboard writes and a shared CopyButton for extension drafts.
- 4c5c343: Add Upgrade all and per-row Upgrade buttons to extension settings, add a drop zone that copies an extension folder into .pstdio/extensions, show Reload with source-fix advice for local extensions, offer Copy error and Upgrade on load errors, and make Reload act on the requesting project's source and report the real validation error.
- 498fa1f: Require explicit navigation and resource removal on extension API alpha.14.
- a6e7c99: Sessions no longer become read-only when saved and agent history disagree: history reconciles with the saved conversation winning, and the "Conversation cannot continue" banner, `SessionHistoryIssue`, and `onHistoryIssue` are removed.

### Patch Changes

- 4ec57a5: Keep shared navigation mounted during selection changes, support project-scoped extension navigation, and show settings entries as their data becomes available.

## 0.36.1

_2026-09-28_

## 0.36.0

_2026-09-28_

### Minor Changes

- 8012028: Open one folder per project and resolve files and sessions through Git-optional workspace providers.
- dc5d073: Preserve complete conversation history across reads, checkpoints, and resumes with guarded run ownership.

### Patch Changes

- dc5d073: Recover saved history that was cut short between repeated tool calls instead of reporting a conflict.

## 0.35.0

_2026-09-26_

### Minor Changes

- ab79d8d: Add atomic workspace and session resource anchor mutation APIs.
- 3964c0d: Add extension-owned durable automation runs and status events.
- b893c60: Show provider icons and trailing selection checks, disable inactive choices, and reveal help from compact information icons.
- d7c3128: Expose conversation recovery, scoped view events, and cancellable session and workspace reads.
- 8bf80ba: Add workspace APIs and provider-based creation while preserving existing extension contracts during staged releases.

### Patch Changes

- f585ab6: Build published type declarations with rolldown-plugin-dts, cutting type build time from about 38 seconds to under 5 seconds.

## 0.25.0

_2026-09-25_

### Minor Changes

- a8f6354: Add handler navigation and resource lifecycle APIs while preserving existing extension behavior.

## 0.24.1

_2026-09-14_

### Patch Changes

- 7a4b8b6: Align Bun runtime and type definitions to 1.4.2 across development and builds.
- 500f117: Fix CI races and SSE shutdown errors, and speed up cold runtime, dashboard, and extension webview startup with Bun 1.4.2.

## 0.24.0

_2026-09-10_

### Minor Changes

- 7d7d794: Allocate extension resource identities and restore mutation events, queue recovery, and webview reuse.

## 0.23.0

_2026-09-09_

### Minor Changes

- e7b0c05: Expose dashboard URL helpers and project-scoped webview subscriptions with shared event ID resolution and reconnect invalidation, and fix desktop startup and webview module reloads.

## 0.22.1

_2026-09-08_

### Patch Changes

- 62918f4: Add scoped extension checks, repair guidance, and package version diagnostics.

## 0.22.0

_2026-09-07_

### Minor Changes

- c84459e: Define one contribution-ID grammar (lowercase kebab-case segments separated by dots), enforce it as an error in `pst extensions check`, resolve host-published refs without owner prefixing for every contribution kind, rename first-party ids to the grammar (extension API 1.0.0-alpha.6), and migrate stored automation scopes, runs, schedule and skill preferences to the renamed ids.
- 19ee208: Make grouped collection displays and board rules extension-owned instead of workspace and status special cases.
- 99d8075: Revise workbench composition, package delivery, navigation, typed controls, and placement lifecycle across the extension API.
- 99d8075: Replace hybrid pages with separate static and resource pages, explicit parents, and panels that follow the selected resource when closing tabs.
- 99d8075: Unify mode panel policy, preserve visibility controls in custom navigation, and use layout state for docked panels.
- 99d8075: Replace the placement lifecycle flags with one explicit model: static items declare `presence`, resource bindings require `cardinality` and own their Add panel `add` action, page slots use `openOn: "page-resource"`, keybindings execute navigation `action` values, and region size policy moves to mode and host `regionSettings`.
- 99d8075: Replace Extension Lab with five complete showcases and support mode themes and chrome.
- 01911e8: Add typed workbench pages, panels, locations, regions, and navigation validation.
- 6c42fb6: Expose host-managed extension upgrades through the CLI.
- 99d8075: Unify Core and extension view authoring, compose Sidenav placements as vertical sections, move Lab and Tickets onto canonical page navigation, hide template settings without a provider, keep new tabs at the right edge, and render one tab status glyph.
- 1d30451: Add a mount-scoped `artifacts.read` webview capability with typed client reads (list, readText, imageUrl), host-enforced mount confinement, size limits, a raster-image allowlist, and short-lived signed image URLs

### Patch Changes

- 2ac2e6a: Render extension-owned template and resource parameters as modal dropdowns.
- 99d8075: Fix page panel closing and explicit navigation; validate public extension examples and authoring guidance.
- 3bd3d7e: Support running pstdio from a source checkout on Windows: `.cmd` command wrappers, safe resolution and cmd.exe argument escaping for npm `.cmd`/`.bat`/`.ps1` shims, copied (not symlinked) extension files in the runtime cache, and hidden console windows.

## 0.21.0

_2026-08-27_

### Minor Changes

- 3e31835: Add CLI, SDK, and dashboard clients for automation tokens, runs, and managed connections.
- 5329cb7: Replace overlapping extension UI contracts with alpha.4 views, placements, navigation, and shared workflow statuses.
- d429bb5: Add persistence and public contracts for remote execution, managed connections, and automation runs.
- 40e4fd6: Add provider-backed workspace creation.
- d7a5b16: Move template content and editing workflows from core into owning extensions.
- d7a5b16: Add extension package files, host state, safe worktree cleanup, and scoped repository files.
- d63d57d: Remove the host workspace mode and target workspace actions with workbenchResourceKinds.workspace.
- 545d925: Pass command and middleware parameters as the second handler argument across the extension API.
- 545d925: Add stable workbench views and migrate extension navigation.

### Patch Changes

- 82138c3: Update the Bun toolchain requirement to 1.3.14.

## 0.20.0

_2026-08-25_

### Minor Changes

- 8db7aa1: Add a typed webview client (`createWebviewClient`) with react-query hooks to the SDK and expose the owning extension id to webview guests.

## 0.19.0

_2026-08-24_

### Minor Changes

- 88e89b2: Add workspace file browsing, stable Monaco editing, file and folder actions, drag-to-move entries, file icons, live change badges, current and fork-point Changes views, and macOS Finder reveal.
- c257623: Fetch default extensions from Git, add concurrent Available installs with contribution details and upgrades, preserve data across clean reinstalls, and seed isolation with a repo-local notification example.

## 0.18.0

_2026-08-21_

### Minor Changes

- d34a989: Add workspace filtering to the session client for attempt orchestration.
- 86f01d9: Remove unwired extension renderer surfaces and legacy navigation metadata.

### Patch Changes

- 8b7adf9: Add extension composition contracts: resource kinds with semantic slots, resource-panel contributions, plural mode recipes, navigation targets, hierarchy providers, one shared renderer base, and one reference rule with stable composition diagnostics
- 883e31b: Add explicit row activation callbacks for data table and Kanban renderers.
- 7cb9939: Replace renderer-owned command bindings with private callbacks.
- 4dc237f: Share renderer invocation context contracts across first-party renderers.
- 7c538c9: Unify extension navigation targets and placement strategies.
- 62aedfb: Make composition the sole owner of panel placement and expose placement-aware panel queries.

## 0.17.0

_2026-08-13_

### Minor Changes

- 0ade6ec: Add a watch-based extension development workflow with dependency recovery.
- cf7f9d4: Secure local runtime REST, SSE, WebSocket, and extension process transport.

### Patch Changes

- 0818856: Re-export extension automation, harness, and attempt-fix API types.

## 0.16.0

_2026-07-28_

### Minor Changes

- 7e9c33b: Add a first-class workbench data table renderer for modules and extensions
- 43a57b9: Rename the data renderer API to kanban renderer and adopt the saved-view Kanban design.
- 39de767: Restore ticket interactions and settings, add renderer-owned create forms, and refresh local extension modes.
- da4ea62: Rename Sidebar to Sidenav and add persistent Sidenav visibility and ordering
- 73bc10c: Preserve mode-owned layouts while switching panels without resetting project chrome.
- d5455b0: Render create forms from the full param vocabulary and the resource's own editable attributes: add markdown and files field types, localize field and chrome copy, and reject unsupported param types instead of dropping them.
- b4b601b: Unify Workbench panel authoring, presentation, navigation, and persistence APIs
- 9c5337a: formalize extension roles and persist project-scoped workbench navigation

### Patch Changes

- 3acfedb: Add configurable harness run parameters, dynamic provider-qualified model catalogs with model-specific thinking levels, concrete model defaults, and isolated dev seeding.

## 0.15.0

_2026-07-09_

### Minor Changes

- bdfaf8d: Add a native workbench `controls` render surface: extensions contribute command-backed control panels (query/update/apply/reset) that render through the @pstdio/ui ParamEditor, and the check/metadata pipeline threads `controls` records end to end. ParamEditor also gains range, segmented, action, anchor-grid, vector, and file-drop inputs under `param-editor/inputs`.
- 51d5a3f: Stamp the host workspace id into a worktree's `.pstdio/config.json` on creation so CLI and extension commands run from inside the worktree resolve their current workspace without a flag. The execute endpoint resolves the worktree path from the workspace id and threads both into the command environment, surfacing `ctx.workspaceId` to commands.
- 9b18789: Add the workspace terminal foundation: host-owned workbench terminal surface backed by the Bun PTY supervisor, `terminal.session` webview capability with host→guest event delivery, `ctx.terminal` runtime wiring, and `createTerminalSessionBridge` in the SDK. The workspace-mode example replaces its static terminal mock with the real surface, and dashboard extension contributions now stay live during same-project metadata refreshes.
- 51d5a3f: Provision agent skills through an awaited workspace lifecycle so a session never starts before its skill files exist — fixing the intermittent "Unknown skill" in worktree-backed sessions. Workspace creation now emits an awaited `workspace.provision` event (harness extensions sync their own skill directory) before the workspace is marked ready, session launch waits for readiness, and background setup runs on a non-blocking `workspace.ready`. Harness extensions own their file contributions via the new `ctx.skills` and `ctx.workspaceFiles.syncDir` SDK surfaces, so the host no longer hardcodes `.claude`/`.opencode`/`.agents`.

### Patch Changes

- 51d5a3f: Preserve workspace context for nested extension commands.
- 879312c: Add a React xterm.js terminal surface (shipped as `@pstdio/ui/terminal`): a high-level `<Terminal />` component plus a lower-level `useTerminalSession` hook for advanced webviews, consuming the `terminal.session` bridge surface.

  Update planner extension button variants for the current Chakra UI recipe surface.

## 0.14.0

_2026-06-28_

### Minor Changes

- aec472d: Add durable notification center and inbox workflows.

### Patch Changes

- aec472d: Fix notification review actions, extension attribution, and merge completion handling.
- 21d7d58: Extension tree renderers can mark sections and nodes with canHide to opt them into the host tree's hide/show customization menu.
- 56fd893: Add `ctx.sessions.list()` to the extension command API so extensions can enumerate a project's sessions (and their anchors)

## 0.13.2

_2026-06-23_

### Patch Changes

- 0ca1dca: Restrict session attachment uploads to supported document, image, and code files.
- 0ca1dca: Add prototype session attachments across CLI, dashboard, API queueing, and harness dispatch.

## 0.13.1

_2026-06-16_

### Patch Changes

- 2d78f9a: Drop the framework's hardcoded `ticket` slot inference and open `templateTypeSchema` to a string so extensions own their own template types and slot ids.
- 28b38cb: Let extension settings panels declare a sidebar `icon`; default to `Sliders` when omitted, and set `list-checks`/`tag` on the planner's status and tag panels.

## 0.13.0

_2026-06-14_

### Minor Changes

- 989ffbe: HarnessProvider gains an optional `skills` layout ({ dir, globalDir }) declaring where the agent discovers skills; the KNOWN_AGENTS registry exports (KNOWN_AGENTS, findAgent, isKnownAgentId, KnownAgent) are removed and AgentInfo now carries the harness's skills layout. agents.info() accepts a project filter.
- 989ffbe: Show linked workspace badges with diff totals on ticket board cards.

## 0.12.0

_2026-06-11_

### Minor Changes

- fcc68a9: Add a host-native file renderer primitive: extensions declare a `fileRenderer` view body backed by load/save commands, and the workbench renders editable markdown (MarkdownEditor), editable code (Monaco), or read-only images by file type — no webview.
- bb253f4: Replace the thin HarnessProvider with a transport-neutral lifecycle contract (capabilities/detect/listModels/start/resume/reattach/getMessages with an injected event sink and approval channel) and re-export the harness data contract types from @pstdio/sdk/extensions. The agents client shrinks to info/models (config setup/update/remove endpoints no longer exist).
- fcc68a9: Add the terminal session backend: `ctx.terminal` SDK surface, `TerminalSession*` contracts, and a host PTY supervisor built on Bun's native terminal API.

### Patch Changes

- fcc68a9: Use project shorthand when allocating planner ticket IDs
- fcc68a9: Show ticket Workspaces empty states and reopen default tree sections when ticket views start.
- fcc68a9: Add an optional `submitLabel` to tree actions so an action can rename its params dialog confirm button.

## 0.11.0

_2026-06-09_

### Minor Changes

- 900909c: Session and workspace lifecycle payloads carry generic resource anchors only; drop the ticket-specific fields from the SDK types so the host stays domain-agnostic.
- ca7222b: Upgrade data renderers with schema-driven attributes, live option colors, custom empty states, list grouping controls, row actions, and dashboard bridges for extension-backed boards.
- 6e40115: Add an extension keybinding contribution API backed by TanStack Hotkeys, surfaced in extension checks, workbench metadata, and the extension testbench.
- ca7222b: Add the extension platform runtime with user and repo extension discovery, extension settings, workbench attachments, hot reload, packaged extension loading, and SDK workbench target APIs.
- 6f35233: Add command palette resource provider contributions.
- d37d82b: Add generic host primitives `ctx.repoFiles` (the invocation repo's working tree, scoped to its root) and `ctx.workspaces.list()` so extension commands can read/write project files and enumerate workspaces without domain-specific core code.
- e887758: Add extension translation tokens, bundles, locale-aware host rendering, and localized extension-lab samples.
- 6de1f50: Add command-backed extension tree renderer contributions.
- ca7222b: Make the planner extension own ticket storage, board rendering, CRUD actions, create modal, markdown editor, status settings, tags, and detail properties.
- ca7222b: Add ticketless and default workspace flows, workspace status automation settings, worktree setup helpers, and CLI/API create and delete support.

### Patch Changes

- 6de1f50: Add explicit extension command palette contributions
- 6f35233: Add prompted rename actions for planner ticket files.
- ca7222b: Fix file picker cancellation and autosave flush ordering
- 0fcf801: Show ticket-linked workspaces in the ticket sidebar, sort them by latest workspace activity, and make file/image selection explicit
- 6f35233: Add a command palette resource provider API: extensions contribute dynamic, searchable palette results via a queryCommand instead of static command entries.
- 3f77df4: Add workspace rename support across the API and SDK.
- 8891110: Remove legacy backend ticket tables and restore planner-owned ticket workflow automation.
- ca7222b: Support binary request bodies in the SDK request helper
- ca7222b: Fix workspace visibility, ticket creation, and settings panel regressions
- ca7222b: Polish command palette focus colors, sidebar tree reloads, diff loading states, resource icons, side-panel onboarding, shared control behavior, and extension lab layout styling.
- 900909c: Preserve workspace context for header/session actions and expose session resources to extensions.

## 0.10.0

_2026-06-01_

### Minor Changes

- f6ec9d8: Align workbench attachment target names with the renamed layout areas: `workbench.top.actions`/`workbench.top.overflow` → `workbench.nav.actions`/`workbench.nav.overflow`, and `workbench.main.bottom` → `workbench.secondary`.
- f6ec9d8: Replace the legacy project-local automation system with an extension platform: user/repo extension discovery and load scopes, first-class extension settings, extension-provided mode layouts, host-owned workbench target attachments and header actions, hot reload, and SDK workbench/ticket APIs.

### Patch Changes

- f6ec9d8: Add the core tickets extension with bundled ticket skills and templates.
- f6ec9d8: Export all worktree hook context types and use the typed SDK worktree event in the core worktree extension.
- f6ec9d8: Improve shared UI controls: command palette keyboard navigation and focus, arrow-key navigation for tree lists, anchored chat input, breadcrumb separator spacing, and extension SDK authoring types.

## 0.8.0

_2026-05-20_

### Minor Changes

- 57c9122: Move workspace attempt-status automation to a host-owned extension kernel command and remove the default `pstdio-core-workspace` extension.
- 57c9122: Add post-event refs for ticket and attempt-status lifecycle (`ticketEvents.created/statusChanged/deleted`, `attemptStatusEvents.changed`) so extensions can observe these transitions. Removes the unused `"builtin"` value from `extension_source_kind`. Hooks remain observation-only per the spec (gated operations belong on commands with middleware).
- 57c9122: Add extension lifecycle events and worktree helpers for extension-owned worktree setup automation.
- 57c9122: Expose SDK API boundary helpers for settings, known agents, session filters, stream transports, sync projection, and file content access.

## 0.7.0

_2026-05-17_

### Minor Changes

- bdbd3cf: PS-295: SDK `followupSession` queues follow-ups against active sessions instead of failing. `POST /sessions/{id}/follow-up` now returns 200 with a `follow_up: { status, queue_position? }` envelope, allows multiple pending entries per session dispatched FIFO after each terminal transition, and the plugin dispatcher logs swallowed post-hook rejections.

## 0.6.0

_2026-05-16_

### Minor Changes

- e3693cb: Add capability-gated bridge webviews for extension routes and workbench renderers.
- 2fa3aa2: Add native extension theme and file icon theme contribution support.
- 4636558: Remove extension identity fields from defineExtension contributions.

### Patch Changes

- 1cdb3c0: Add global session concurrency settings, persisted queueing, restart recovery, and queued-session UI.

## 0.5.0

_2026-05-10_

### Minor Changes

- 3217943: Move the dashboard command palette to opt-in via a new `projectSlots.commandPanel` menu slot. Extensions now choose which commands to surface in the palette by listing them under `menus`, mirroring how header buttons already work. Drops the prior `commandPanel: boolean | object` field on `CommandDefinition`, the `CommandPanelContribution` interface, and the `excludeFromPalette` record field that was opt-out.
- f934e4d: Expose extension-backed project catalogs and harden ticket shorthand allocation.
- d65a8be: Add API-backed extension command execution and CLI routing
- 095fbd3: Remove package-internal skill and template catalogs now that defaults ship from extensions.

## 0.4.2

_2026-05-07_

### Patch Changes

- 3e89b24: Add the durable extension schema foundation in `pstdio-db`: installed extension sources, scope-aware extension instances, extension KV/collection state, project-owned extension preferences (template/skill), `project_template_defaults`, normalized project skill files (`skill_files` + `entrypoint_file_id`), and reload events. Activity events now accept any `resource_type` string and carry `source_extension_id`; sessions and workspaces expose `anchors_json: ResourceRef[]`. The legacy `templates.is_default` column moves to `project_template_defaults` while the existing API surface continues to compute `is_default` for compatibility.
- 3e89b24: Add editable extension source installation and first-project default extension enablement.

## 0.4.1

_2026-05-07_

### Patch Changes

- 1ca60d5: Tighten the `@pstdio/sdk/extensions` surface: `ParamDescriptor` is now a discriminated union (per-type fields like `options`, `templateType`, `resourceType` only appear where valid), `CommandDefinition` is parameterized by its `params` schema so `ctx.params` is inferred without casts, and a new `commandsOf(extension)` derives typed `CommandRef`s from the extension definition. Added `defineCommand` / `defineMiddleware` / `defineHook` builders, an `apiVersion: "1"` field on `ExtensionDefinition`, capability-mixin interfaces (`UiContributions`, `BehaviourContributions`, …), and JSDoc on the public surface. `MiddlewareDefinition`, `HookDefinition`, and `ScheduleContribution` now split typed refs (`command`/`event`) from untyped string ids (`commandId`/`eventId`) so the typed path can't silently degrade.

## 0.4.0

_2026-04-29_

### Minor Changes

- 0b1dffd: Add activity event APIs and SDK methods for listing ticket, workspace, session, and project activity streams.

### Patch Changes

- 92ce38e: Handle OpenCode question/todowrite UI support and make plugin command execution honor local PATH.

## 0.3.0

_2026-04-24_

### Minor Changes

- 115d70c: Add `saveTicket` SDK plugin helper that persists a local ticket file, its attachments, and artifacts via the client, mirroring `pstdio tickets save`. Use it from plugin hooks or actions to upload ticket edits from a worktree. The bundled code-review lifecycle plugin template now calls `saveTicket` on review-ready transitions so ticket edits and generated artifacts are persisted before the review session starts.
- e6b9f1e: Add first-class scheduled plugin handlers with cron validation, runtime execution, and bundled schedule examples.

### Patch Changes

- c12f747: Fix runCommand to inherit runtime process.env updates when no env option is passed, so plugins picking up PATH mutations see them.

## 0.2.1

_2026-04-17_

### Patch Changes

- 013310f: Fix OpenCode session timeout and restart recovery: separate provider-managed lifecycle from activity-managed lifecycle and add disconnected session status
- c9a2e69: Fix `pstdio tickets save` failing with opaque `[object Object]` errors when the ticket had a `blocked_reason` frontmatter field, and surface zod validation errors in the SDK client instead of stringifying them.
- 3a77d88: Support multi-file bundled skills end-to-end across install paths, API responses, and dashboard skill viewing.
- b01f555: Add `pstdio plugins list` and `pstdio plugins register` commands.

## 0.2.0

_2026-04-06_

### Minor Changes

- 1d384f8: Move `renderPrompt` off the SDK root export and keep it available from `@pstdio/sdk/prompts`.
- 1d384f8: Split SDK ticket attempt helpers into session-backed createAttempt and workspace-only createWorkspace.

### Patch Changes

- 1d384f8: Add a `createSession` plugin helper that automatically injects `project_id` from plugin context.
- 1d384f8: Make session hook contexts expose `ticket` and `workspace` as full objects when a workspace is linked.
- 1d384f8: Add a workspacesForTicket plugin helper for ticket-scoped workspace lookups.
- 1d384f8: Publish the SDK from built dist artifacts instead of raw source.
- 1d384f8: Surface rich ticket and workspace hook objects.
- 1d384f8: Expose ticket/workspace objects in session hook contexts.
- 1d384f8: Add a plugin follow-up helper and fix review lifecycle session routing.
- 1d384f8: Include ticket status_name in session hook ticket context and SDK typing.
- 1d384f8: Consolidate plugin runtime boundaries: introduce pstdio-api-contracts for shared API types, make SDK and API consume contracts, move hook dispatch into pstdio-plugins/hooks, delete pstdio-hooks
- 1d384f8: Keep SDK root imports scoped to shared client and types.
- 1d384f8: Normalize plugin helpers so `ticketId` and `workspaceId` accept either canonical IDs or shorthand refs.
- 1d384f8: Narrow plugin action `ctx.target` by `targetType` discriminant — no cast needed.
- 1d384f8: Align TypeScript dependency ranges to ^5.9.3 across workspace packages.
- 1d384f8: Update setTicketStatus helper input to { ticket, status }.
