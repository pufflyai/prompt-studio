# pstdio

## 0.54.0

_2027-01-02_

### Minor Changes

- 2296497: Show the tickets, sessions and previews linked to an Activity comment with `Activity.Resources`. Long lists collapse behind one button.
- a0e012a: Show when another participant is typing a new Activity comment or a thread reply.
- 9c01120: Apps with their own sidebar show "Back to project" above it, and apps without one list it in the page menu. Dragging a section in a sidebar no longer moves the whole sidebar too.
- f1a22dd: Define an indexed data source once with `defineCollectionSource` and reuse it in commands, boards and tables.
- 9c01120: Fit more controls in a panel with `density: "compact"`. Text fields take `rows` and `hideLabel`, and one action can be `primary`.
- 9c01120: Define the layout of all nine native view kinds in extension JSX. Existing declarations retain their default layouts. Use isolated React entries for custom components with hooks and event handlers.
- 9c01120: Place a collection's saved views and filters in the same row as its actions with `Views`, `Filters` and `Spacer`, and mark the main action with `variant="primary"`. Saved views are now round, so they look different from tabs.
- da8fdf4: Build an extension view in one of two ways: `kind: "composed"` with Prompt Studio's components, such as `Table`, `Kanban`, `Controls` and `Panel`, or `kind: "webview"` for your own page. Rearrange a component by listing its parts, such as `Kanban.Toolbar` and `Kanban.Content`. Declare what a resource offers with `actions` on its resource kind, and add actions to sessions and workspaces with `extendResourceKind`. A status bar popover shows its view's title and buttons in a header.

  This replaces the built-in view kinds such as `kind: "kanban"`, `toolbarActions`, `rowActions`, `selectionActions`, `viewMenus`, `menus`, `menuSlots` and `defineSlot`. Installed extensions keep working. Change these declarations when you update an extension to this SDK.

- f1f8f6e: Connect extensions to providers that use a browser and a device code for sign-in.
- 9c01120: Let a mode open its side panel as a floating window with `regionSettings.side.presentation`.
- 9c01120: Let a composed view float its buttons over the content instead of placing them in the header, with `toggle="floating"` on `Panel` and `placement="floating"` on `Action`. Panels that do not fit beside a narrow view now open over it.
- 88fa582: Browse and import conversations in harness settings and continue them in their original agents. Add a reusable Agent Client Protocol client for harness extensions.
- 9c01120: Leave an extension's app mode from anywhere. Clicking the project name returns to the last project page, and browser Back and Forward restore the mode of every entry instead of showing the app's layout without a page. Extensions can add their own back control with `workbenchCommands.leaveMode`.
- 9c01120: Show list attributes as plain text columns with `display: { kind: "text" }`, and make a row stand out with `emphasized`.
- 9c01120: Keep a webview and a controls view in step while a value changes. With `client.controls.live(view, onEdits)`, a webview receives each value someone drags or types in the controls view, and shows its own unsaved values there.
- 0ab09eb: The main area always shows one page. It no longer has tabs or an Add panel button, and saved tabs there are dropped. The parts of a page are sections inside it. Tabs live in the side and bottom panels and stay open while you move between pages. **Move to Main** in the menu of such a tab, or dropping the tab on the main area, opens the page of that item. A terminal stays in its panel. Extensions made for earlier versions keep working: the tabs of their pages appear as sections.
- 9c01120: An extension view can place `<Include view={…} />` above or below its body, so one panel can show a form and the resource's links together. The menus of a tab and of the current page list the resource's actions and the view's own actions. An empty list says "Nothing here yet".
- 73ef071: Declare an extension page with its route and one `view`. For sections inside a page, such as files and changes, put `<Tabs>` with a `<Tab>` for each section in that view. The search, filters, `Live` buttons and actions of the open section are in the same row as the tabs. The page's URL keeps the selected section, and a link can open one with `tab: "changes"`.

  This replaces `main` and `slots` in `definePage`, with their `presentation`, `cardinality`, `landing`, `fixedTabs` and `empty` settings. Put side panels in `<Panel side="right">`, or use `definePlacement` for a panel that stays across pages. A page param can no longer be named `tab`. Installed extensions keep working. Change these declarations when you update an extension to this SDK.

- 9c01120: Set the starting width and limits of a composed `Panel` with `size`.
- 73ef071: A panel that you declare with `definePlacement` now opens each item in its own tab: a preview until a person pins it. The `cardinality` setting of its `binding` is gone. For one panel that follows the selection on a page, put `<Panel>` in the page's view. Installed extensions keep working, and the setting in them no longer has an effect.

  You can drag the tab of an item onto Main when the extension has a page for that kind of item. Extensions no longer need to connect the two with `panelView`.

- 3a7a1ad: Use `pst` in CLI help and examples, accept short runtime settings and extension manifest fields, and open existing `pstdio://` resource links alongside `pst://` links.
- 9c01120: Show the project and the page as one breadcrumb at the top of the web app.
- 9c01120: Deprecate navigation trees that a page owns in the `content` slot, which replace the project navigation while that page is open. Own the rows with the mode, or show them inside the page's view. A panel that shows a tree has no button while the tree is empty, unless the panel opens by default. A panel that opens over a narrow view is as tall as its content.
- ac913bd: Quote part of a conversation in your next message. Select text in a session and choose Quote to add it to the chat input.
- 9c01120: Compose actions and child panels directly with the view body. Keep extension controls out of tabs, breadcrumbs and header menus. Existing installed packages retain compatibility adapters.
- f1a9fc3: Show participants, follow a presenter and highlight a selection on a shared board.
- 7d306dd: Let extensions verify the current participant and check actions on shared team resources.
- 1ce4a9d: Share opt-in presence, temporary view state and short-lived events on a project resource.
- 9c01120: Let a mode show one header with `singleHeader`. It names the page, holds the page's buttons and panel switches, and keeps the resource's other actions in the page's menu.
- 73ef071: Boards, tables and lists use less vertical space. Saved views, search and filters share one row with the buttons of the view, and with the tabs of the page when it has sections. A board or table with only one saved view no longer shows a tab for it.
- f4e24cc: Let chat views offer a suggested reply that Space fills in, and let extensions ask a model for a short text without creating a session.
- 2caf21a: Remove machine tokens, the notification inbox and concurrency limits. Migrate clients to paginated queries and extension API 0.7. Existing user extensions targeting 0.6.7 keep their manifests and data. Replace calls to removed APIs. The upgrade exports inbox history beside the database and discards machine credentials.
- ddd6b60: Remove the deprecated `lastCommand` webview prop in extension API 0.7. Command results stay with the caller. Use `client.events.subscribe` or `refreshOn` to refresh other views.
- 25533ad: Play, seek and loop supported MP4 recordings directly in Project folder.

### Patch Changes

- 0ebe8cc: Give an extension's `Action` the placement `menu`, which lists it in the menu of its page or tab without a button.
- 9c01120: Extension views can place `<Activity />` above or below their body, so comments and changes sit under a document. Controls views can use a `tokens` field, which shows each entry, such as an email address, as a bubble. Menus and popovers have rounder corners. A side panel stays docked or floating when you hide and reopen it.
- be48fa1: Quit and restart for updates sooner while extensions are still loading, instead of waiting for every project's extensions to load first.
- 4b0917f: Boards, lists, tables and controls open without showing the page loader first. Prompt Studio loads their code shortly after it starts, and a view opened before that shows its own skeleton. `@pstdio/ui/data-table-skeleton` and `@pstdio/ui/kanban-skeleton` provide these skeletons without the full components.
- c6ba297: Install Slack separately alongside Channels and reconnect the same Slack app to keep saved routes, permissions and thread history. Supervisor can now continue conversations from other channel providers.
- 240ab0f: The chat input's "to queue" hint shows Enter as a key, and shortcut hints show Enter with a return-key icon.
- 6822bc5: Keep the chat cursor visible. During a response, Enter steers when available and otherwise queues. Command+Enter on macOS or Ctrl+Enter elsewhere always queues during a response.
- 8cb820c: Drag a page by its breadcrumb and move Main by its top edge. See where a tab will land, and leave Main blank after its last page moves away. Right-click the project name in the shared desktop header to open another window.
- 9c01120: Clear a number field or type a number outside its range without saving a wrong value. A rejected change to a control returns to the saved value and shows the reason below that control. Panel buttons sit at the panel's end of the row and are filled only while the panel is open, and a page's Activity button joins that row. Typing over a triple-clicked paragraph no longer merges it with the next block.
- ec97428: Keep typing smooth while sessions stream: closed workspace and model menus no longer re-render their rows on every update.
- 60c161f: Keep panel menus closed until you open them and prevent resizing a panel from reopening menus that no longer fit. Files opens with a file list beside the editor and switches between the list and document on narrow screens.
- 7196854: Enable default tools when you choose a folder while a Cloud project is still downloading.
- 6ad5580: With the Teams flag on, a team owner can choose **Invite** in the Prompt Studio Cloud item to copy a link for several people. The invitation page opens the shared project in the app, which asks for sign-in and offers the download if needed. `pst teams invite-link --project` names the project that opens.
- cbb9c01: With the Teams flag on, the Prompt Studio Cloud item in the status bar is where you sign in, choose where a project syncs and create a team. The project picker groups projects by team, and **Create project** asks where the new project belongs.
- 8f24b10: With the Teams flag on, you can subscribe to Cloud from the Prompt Studio Cloud item, if your Cloud service sells it. You choose how many seats to buy. After the payment, Prompt Studio finishes what you chose: syncing the project or sharing it with a new team. Inviting people needs a free seat, and you can add seats from the invite step. The Cloud settings show what you pay, and let you change the seats or cancel. `pst account billing` and `client.account.billing` do the same.
- 9c01120: Draw a line between the content of a composed extension view and its header and footer, and put a toolbar's line on the side that faces the content.
- 9c01120: Keep the valid actions and panels of a composed extension view when one is invalid, and name the invalid one. Ignore spaces and failed conditions between composed elements. Report misspelled view source options, unsupported conditions and unknown action icons.
- 9c01120: Load every view in a composed extension page, including one view shown in two panels. Resize the panels beside a page with the same divider as the rest of the app, by mouse or keyboard, and keep the chosen width and open panels. Keep the page visible between open panels in a narrow window. Show the page's action menu beside the breadcrumb, stop repeating a resource's actions, and keep composed controls when a refresh fails.
- 9c01120: Keep a long panel scrolling on its own beside a tabbed extension page, and highlight the rows an extension marks as selected when its rows run a command.
- 9c01120: Keep boards, tables, transcripts, terminal messages and action labels visible and scrollable inside Row and Column, and keep the default spacing between grouped parts and custom card content.
- 978b051: Extensions can now join a specific running request with `steerIfRequestId`. Messages queue separately if a different turn is active. Standalone extension validation also supports toolbar commands supplied by another installed extension.
- 2276c23: Keep sessions started by Planner and other extensions running after the calling Supervisor turn ends.
- 32a2870: Show all enabled quotas together with striped forecasts and projected overages. Use the graph icon to see balances, projections and limit crossings in one dashboard row per harness.
- 4f5d606: Expand commands and shortcuts in extension details, copy source information, and manage installation from the header.
- 7c5dd53: Manage service connections, API tokens and browser sign-ins in each tool’s Settings page. Each service shows its state and one **Connect** button, asks only for what is missing and tests the connection itself.
- 254aa60: Long extension errors scroll inside their popover, so Copy error and Upgrade stay visible instead of the text spilling over the page.
- e7c0482: An extension's details page shows when its version was released. Installed extensions show the date of the installed release and available ones the date of the release you would install. Extensions from a folder or GitHub show no date. `api.extensions.release` reads the date of an installed release.
- 7c5dd53: Open Extensions in a dialog so you can manage tools without leaving your current page. Copy a link that opens one extension directly.
- 3877f7f: Sign in to a self-hosted Cloud deployment with GitHub from Cloud settings or `pst login --provider github`. Operators can restrict new GitHub sign-ins to active members of a GitHub organization or specific GitHub user IDs.
- e295583: Open linked pull requests and CI runs on GitHub in projects using the default resource openers.
- bea2dd5: Allow extension views to request the project's default agent and model without restoring the last selection from a browser.
- 9c01120: Show a view's actions, and a page's Activity, as icon buttons with a tooltip. The menu of a saved view no longer scrolls when it fits, and its Delete entry looks like the other delete buttons. "Back to project" works when the last project page now belongs to an app.
- dcae332: Close project windows independently, show updates in every project window, and preview shortcuts with Command–Option or Control–Alt in tooltips. Keep icons visible, tighten the breadcrumb controls, and align floating panel margins.
- da8fdf4: Load an extension file that uses both JSX and `packageAsset`. It failed with "jsxDEV is not defined".
- 487095f: Keep a file tree and a ticket's properties in place when another file opens beside them. A linked session that finishes loading no longer replaces a tab you chose in the meantime.
- 8ecd48f: Keep extension panels and status widgets working when navigation leaves the current page open.
- 9c01120: Text is one pixel larger at the small and default sizes. View and filter rows are as tall as tab headers. The menus of a tab and of the current page list actions first, then **Panel** with the moves, then **Location** with Copy link. A view beside the page no longer repeats its tab's menu behind a "…" button. The fullscreen button only appears when the mode has another panel to hide.
- 3f87cb4: Open views refresh while a long-running automation is working. For example, Slack settings show Connected as soon as the gateway connects, without reopening the page.
- 6b73302: Move dragged items and panels with the pointer and show neighboring items in their new positions before release. Highlight destination groups with the Kanban highlight color. Keep dragged panels above sticky headers and let neighboring panels fill the space during the move.
- bf42815: Report missing local extension manifests and dependencies in Extensions and in installed CLI checks while keeping the accepted version available.
- 9c01120: Show a mode's default theme when you enter it, and offer extension color themes and file icon themes in the dashboard again. Leaving the mode restores the project's theme. On desktop, theme choices are again saved with the app's other settings.
- 8841156: The menu of a tab in Side or Bottom has **Move to Main** again. It opens the item as a page.
- 73ef071: A panel that opens by default now appears when its extension loads after your project's layout was saved. Before, it stayed closed until you opened it yourself. A panel that you closed stays closed.
- 9c01120: Every scrollbar has the same size and color, also in extension webviews. Collapsible groups of a properties form use the same heading as the sections of a list.
- df48c1b: Open linked Cloud previews in the browser in projects using the default resource openers.
- 9c01120: Panels that open by default now stay closed when they would leave their view too little room.
- ee48de4: Move panels only by their top, and drop them in a new place after a shorter drag.
- 1893325: Keep the Planner board’s search count in sync with its cards when reopening a cached search.
- b4e5fc2: Start sessions in a prepared project folder as soon as its tools are set up, instead of waiting for extension files to be checked after every app start.
- 50cef81: Project search shows results directly below the search field.
- 7843e90: Keep visited panels and their editors ready when you switch back. Previously opened notes accept input even while the server is unreachable.
- 7843e90: Load fewer scripts when reopening a project and verify the desktop runtime during Debian installation and updates.

  Keep text typed just before a session closes in the editor's pending changes.

- 9e156f1: Read less data when reconnecting sessions after a restart and checking which queued messages can run.
- 7727a90: Keep published starter tools available when their manifest supports both the API they were built with and the new host API.
- d7d1536: Open pickers and file trees faster when extensions read unchanged files.
- 072b093: Open the Sessions widget faster by preparing recent and pinned sessions before the first click and loading older pins together.
- 9c01120: Menus are as wide as their content and keep a small distance from the panel they open from. A side panel that you close stays closed when a slower action finishes afterwards. A document keeps saving when only another field of the same record changed, such as a note's icon, and a slow reload no longer brings older text back while you type. An empty activity list shows a small message without a title.
- 3f74b1f: Check unchanged prebuilt extensions without reporting missing build dependencies or duplicate themes from multiple installed versions.
- 305869f: Keep project navigation visible when you select a session in the Sessions widget while UI Canvas is open.
- 23a2c71: Require API 0.6.8 or later when publishing with only `engines.pst` so Prompt Studio 0.53.0 selects a release it can read.
- c3288d8: Reconnect open Markdown editors automatically when their text session expires and keep unsaved edits if reconnection is blocked.
- 6df1854: Keep an accepted extension page available when its local entry or manifest disappears, and preserve build errors for other pages during recovery.
- cb1272b: Pressing Enter as soon as a `#` suggestion appears picks it instead of sending the message.
- d7aee2d: The `#` reference menu shows single-line results as each source answers and reuses the last results for the same search.
- 142149f: Upgrade several extensions together without the project reloading its extensions over and over: changes that arrive together now cause one reload.
- 31f8602: Keep drafts in open menus when moving a tab between panels.
- 11e2871: Wait for project folder setup before restoring Supervisor workspaces and keep saved Slack credentials when an upgrade review installs the unchanged published release.
- d48a804: Resume setup from the command palette, keep each project's last submitted step and explain how to run an agent when no command-line tool is detected.
- 094d648: Keep unfinished input in an open Main popover when switching projects and returning.
- 96c5199: Recover pending Markdown edits on a fresh connection when the original text session closes before a save is acknowledged.
- 351701e: Strike through text from the rich text selection toolbar or with ⌘⇧X (Ctrl+Shift+X on Windows and Linux).
- 413f9cd: On macOS, Prompt Studio replaces a background server that cannot read your project folders, and one unreadable extension folder no longer stops the other extensions from loading.
- 9b60131: Preserve workspace creation results and verified Git cleanup during extension reloads, and stop retired storage migrations between pages.
- ad89538: Keep workbench views and status controls usable when a sandbox blocks browser storage.
  Continue scrolling the article when a long alert reaches its end.
- 51ef60a: Load extension views and their relative scripts, fonts and images in private Cloud previews.
- 6feae8b: The Sessions widget now scrolls through long histories and loads older sessions as you reach them.
- ba34898: Select several files and folders in the Files tree with Shift-click or Cmd/Ctrl-click, then delete or move them together. Delete commands run from menus and tables now always ask first.
- b0f0c2a: Keep agent follow-ups, forks and restart recovery in the active workspace and protect shared attachments during overlapping submissions.
- 99820c3: Show a session's status as a tooltip on its icon in the Sidenav and resource lists, and read the status in plain words. Show navigation tooltips beside the panel to keep its rows visible.
- 2e9e7ee: Open status-bar popovers from keyboard shortcuts and links, add the Sessions widget flag, and remove the floating Side panel bubble. Status-bar items can show a label, an icon and a new-activity dot, and open a view in their popover. The Side panel shortcut now reopens the Side panel in Main fullscreen. Tree rows that save their own moves, such as pinned sessions, can be dragged out of their group and onto any panel, and those drops show at once. Date labels and empty-state rows are plain text instead of buttons.
- 0056825: Choose Sessions in the command palette to open the enabled widget, then use Up, Down and Enter to open a conversation in the Side panel.
- 3f87cb4: Settings support icon buttons beside group headings and compact inline forms that share the page’s save and reset controls.
- 3fe474c: You can move an existing project to a Cloud team with `pst projects share` or `account.moveProject`, and back to your own devices with `account.moveProject`. It keeps its history, files and agent sessions, and your other devices follow. `pst teams create --open-to-members` creates a team whose members can open all its projects.
- 4397f38: A tab in the side or bottom panel keeps its open section when you reload the app, move it to another panel, or drag it onto Main.
- 73ef071: An unpinned tab that you opened in the side or bottom panel now stays when you go to another page. It closes when another preview replaces it or when you close it. Tabs that a page opens by itself, such as a ticket's latest session, still close with that page.
- 8841156: A sidebar row that opens one section of a page is highlighted only while that section is open.
- 3cf2be6: The sidenav slides in when you open a section with its own navigation and slides back when you return, unless your system asks for reduced motion.
- ec97428: Keep the Sidenav quiet while agents work: when one session changes, the session list updates only that row instead of every row.
- 3e5a294: Sorted Kanban boards and lists no longer make cards look reorderable within a column. Cards still move to another column, group or lane.
- da8fdf4: Announce a status bar widget by the label it shows. Screen readers announced the title of its popover instead.
- c00ccd7: Remove the stray scrollbar at the right edge of status bar widgets.
- 10b7eac: Keep menu drafts when moving tabs between panels and verify the desktop runtime at launch on Windows.
- f97cf36: Keep drag helper types compatible with strict React 19 projects.
- 9c01120: A page control that already supplies every input of its command now runs at once instead of opening a form.
- e2a3968: The Add menu in a tabbed page's Main now offers only that page's own tabs. You can still drag other panels, such as a terminal or notes, into it.
- 6294ce9: Invite several people to a Cloud team with one link: `pst teams invite-link` or the `inviteLink` operation of `account.writeTeamMembership`. `--reset` stops earlier links.
- 19235c5: A dragged tree row now shows the provider's updated tree as soon as it refreshes. Before, unpinning the last pinned session left the Pinned group hidden until the list was reopened.
- 8491ab1: Upgrade extensions while other extension commands are running: commands that outlast the reload are stopped instead of blocking every later upgrade.
- 16afb85: Use current workspace hooks and harnesses when a long-running Slack worker starts a session. On macOS and Linux, the local CLI can verify an active OpenCode shell without an invocation token in its environment.
- 16aa987: Wait for the open section of a tabbed view to render before reporting extension test coverage.
- 7239b01: Report missing extension dependencies on Windows when a watched package folder is removed.
- 2f9e3df: Keep personal history syncing on Windows when a reader briefly holds the index file open.
- b305722: Keep completed preview tours closed and failed views recoverable, keep dragged items solid and in line with their list while the others slide aside, and keep fixed tree rows still during drag and drop. Navigation groups, status widgets, project tabs and tools make room without covering each other. Carry a whole panel under the pointer while its neighbors slide aside, and put Navigation, Main and Side in any order from left to right. Edit queued messages directly in the chat input. Project mode now opens former bottom tabs in Side.
- 374b59e: Speed up file searches in large workspaces and prevent overlapping rows when expanding matching folders.

## 0.53.0

_2026-12-18_

### Minor Changes

- d967aa9: Save collapsible swimlanes by a single-select field in each board view and move cards between lanes, columns and groups.
- 283072c: Type # in chat or Activity to find a project resource and link it to the conversation when you send.

  Group resources by type and press Enter to select before sending. The # menu uses the same rows as resource search. Click a badge in the chat input to open the selected resource or read the skill instructions before sending. Chat keeps angle-bracket placeholders visible.

  Show up to 20 recent results per resource type in the palette and composer. Search by title or shorthand to find older items. Selected references stay with saved chat drafts. Activity handoffs include references from earlier replies and allow retrying failed links. Slash commands include project skills and available sign-in actions. Resource providers can return a continuation cursor.

- 3aa76c6: Let themes set document text size, line height, heading sizes and heading weight in the rich text editor.
- 8fb9bec: Install extensions from GitHub or a folder, review replacements before installing, and use PSX for catalogue discovery and updates. SDK clients must request registry origins to browse PSX. Replace catalogue `ref` requests with a GitHub URL and reviewed commit.
- d967aa9: Let companion extensions add a compact lane to a native board.
- a4d5ba5: Let extensions discover and call enabled commands that share a typed contract, and refresh webview results when providers change.
- 79cab7c: Extensions can send a reply into a session's running turn with `steer: true` on an existing-session submission. The reply joins the running request, so its receipt reports that request's status and final answer. When the agent cannot take live input, the reply is queued as before.
- 72cce3d: Let extension editors show unsaved changes on their own workbench tabs.

### Patch Changes

- 40f753c: Use less backend CPU on macOS while extensions run child processes. The backend now reads process details directly instead of launching `ps` five times a second for each such extension.
- ee0f671: Clarify when agents can merge benchmark repairs and when human review and merge are required.
- 464eb73: Refresh board lanes alongside their cards and clear the selection when its row disappears.
- 1b732d8: Keep chat typing, streamed replies and session navigation responsive by skipping unchanged rows. In narrow panels, the outline slides out from the edge and the docked composer has square corners. Prompts scroll with the conversation.
- 97754ca: Attach JPEG images and text files of any extension, including patches, to chat. When a file fails, chat names it and keeps uploading the rest.
- 270e098: Closing a tab no longer logs its released streams and reads as failed extension commands.
- 97a9430: Cloud sync status now skips rereading unsent saves for storage owners whose pending changes have stayed the same.
- 5c50f38: Keep bundled extensions available offline after compatible extension API updates.
- e1c89ee: Let extensions group settings in submenus under Project or Workbench, attach prefilled commands to individual groups and show model controls only when needed. Keep credential fields inside the settings form.
- 1a3f27f: Open Prompt Studio links to other projects from chat and extension views. Extension views can pass `/projects/…` dashboard paths and `pst://` resource links to `client.navigation.open({ kind: "href" })`; the app switches to the linked project and Back returns to the source.
- ee00e53: Remove the dashboard's built-in recovery for Planner agent gate launches, which no longer exist.
- 355a010: Desktop notifications start on and silent for questions, approvals and completed or failed agent sessions. Choose Never in notification settings to turn them off. Allow individual extensions to request alerts for their own resources with `ctx.notifications.desktop`.
- 607cc29: Expose the local device identity to extensions without reading workspace limits.
- 8acb89c: Show a message sent directly to a running agent in the conversation at once, instead of a "Delivery pending" queue row until the agent reads it.
- 3e2528e: Enter, replace and remove credentials in the extension’s own settings. The host manages the saved values without a separate Environment access page.
- 21ddb01: `pst extensions test` now reports which dashboard readiness condition timed out, including the methods, origins and paths of requests still pending.
- ef5ad52: Show chat outline previews immediately when hovering over a turn.
- 2dc2108: Activity comments, replies and selection comments now post instantly: the composer clears at once, the comment appears in the feed while it saves, and you can send the next one right away. A comment that fails to save stays in the feed with Retry and Discard.
- 464eb73: Keep board search counts and highlights in sync with the displayed results when filtering by parent.
- b68202e: Keep the Implement Ticket model dropdown open when switching providers.
- 17bf544: List extensions without re-reading the files of extensions that have not changed, so the Extensions page and extension commands no longer load the computer on every listing.
- 6fa289b: A message sent to a running agent no longer locks the composer while the agent finishes its current tool, and the running tool keeps its progress spinner above the message until the agent reads it.
- 2999efe: Keep error causes and source locations in rotating local logs and export a redacted diagnostics ZIP from the CLI or desktop.
- f45bcee: Open installed extension webviews without requesting the marketplace when team policy is available locally.
- eda298e: Jump directly between turns in narrow conversations. Hover or focus an outline mark to preview that turn without shifting the transcript.
- 8cbfa56: Open installed extensions without waiting for the online marketplace.
- 17aa2b7: Open `pst://` resource links from chat or another app. The desktop app switches to the linked project, even when starting up.
- 34fda5a: Allow extensions to link web resources to tickets, sessions and other resources and open them directly in the browser. Show status icons and an up-right arrow for external links. Refresh live statuses in visible views, the link picker and the command palette. Show resources on a single line in the command palette.
  Group saved links by resource type and support collapsible groups that start open and remember their state after refresh.
  Match linked session icons to the current session status across resource views.
- 78394f0: Keep webview build errors visible when scanning installed extensions so switching to a published release avoids a broken copy.
- 4d88f55: Clicking an image attached to a sent chat message opens a preview of it, and SVG attachments show their thumbnail and preview.
- c8eaf9f: Answer agent and extension lists with one database read for a project's extensions instead of one read per extension.
- 02bd682: Reuse unchanged published installations when switching back from a checkout and group older copies in Extensions and Upgrade All.
- 1152565: Keep text edits and offline status updates flowing when an extension preparation worker stops while writing a log.
- a426c18: Shared folders now remove stale files from sync when a populated directory is replaced with an empty one.
- a2489cd: Cloud sync no longer rescans a shared folder when macOS reports a file that has not changed since it was last synced.
- 007767b: Keep the folder you choose when opening a recovered Cloud project while it is still syncing.
- 3be580f: Keep Alt+Shift+R for reopening tabs, move panel positioning to Alt+Shift+P and update shortcut and settings guides.
- d22f92a: Keep extension commands and workspace setup running when projects adopt a shared extension update at different times.
- b79318e: Let a project with one enabled harness pick its default model in Settings → Runtime → Default agent and model when no default is saved.
- 274c356: Keep the copy button, timestamp, and avatar below user messages in sessions.
- d3f32d3: Preview desktop notification preferences and sample session alerts in UI Canvas.
- ef5ad52: Drag pinned sessions back to history and keep list spacing stable when pinning or unpinning.
- ab162a5: Manage scheduled tasks in Settings → Project → Automations. Appearance no longer has a global related-resource switch. Project deletion actions now use danger alerts. Use the same settings rows, visible descriptions and labeled controls across app and extension preferences. Open extension preferences in Settings from the new Configure button and let custom editors declare which fields they handle.
- 05b9913: Manage each extension’s environment access in **Settings → Project → Environment access**. Extensions can bind a maintenance schedule to the device saved in a project record with `deviceRecordKey`, so it keeps running when Cloud sync status is unavailable.
- 3e2528e: Save Slack sources directly from Add source or Edit source. Only allow new sources when Slack is connected and ready to receive messages. Extensions can explicitly use a Settings form submission to confirm their own action. When owner verification is unavailable, direct users to the desktop app.
- ef5ad52: Keep previously loaded rows visible when opening a session from the side navigation.
- 199d657: Size extension status popovers to their content and scroll when they reach the window edge.
- 3ab8f42: Keep status widgets and their popovers connected when switching sessions so agent quotas update to the new session.
- 5869c01: Reduce layout work while replies stream and keep long messages scrolling with the conversation.
- 3326249: Open Prompt Studio page links in tickets and other Markdown documents inside the app, with Back returning to the document.
- d0f641f: Keep extension updates on Windows from failing when another worker reads a staging record.
- f9b46c6: Keep unchanged prebuilt extensions working on refresh and reload when the project has its own dependencies.

## 0.52.0

_2026-12-15_

### Minor Changes

- b000b8d: Expose bounded saved-history search and source excerpts with scoped continuation and explicit unavailable coverage.
- 34dc781: Export extensions as ZIP files from extension details or the CLI, and simplify rename dialogs with a full-width name input and Save action.
- 5c7ca65: Sign in from Settings → Cloud to publish, download, and sync projects with the built-in Cloud controls. Choose a self-hosted deployment under Advanced.
- cb6cb81: Move the Workbench host into the dashboard and preview local extension sources in an isolated dashboard project with `bun run dev:isolated -- --extension <folder>`. The standalone Workbench package and extension testbench are retired from this release.
- f5d6c2d: Extension views can save a choice that stays on one device. `client.preferences.set(name, value, { scope: "device" })` stores the value for the active project on this device only, so view state such as a canvas camera or zoom no longer follows you to other devices.
- 3f4a115: Add bounded collection for extension-owned assets whose references the host can prove are unreachable.
- d01f330: Let themes set button, field, tab, scrollbar, selection and focus styles, and apply them in extension webviews too; keep danger buttons neutral until hover and menu highlights readable.
- 53a8841: Install an extension from a folder with Choose folder, or link a shared folder, such as one in OneDrive, so its changes arrive as updates.
- a2075f8: Publish, discover and install every publisher's extensions through PSX, with scoped credentials, four bundled starter tools, and publisher-owned extension packs.
- 0b1db2a: Add device-local private extension storage and require owner settlement before project sharing.
- 9b11ae4: Choose a Prompt Studio Cloud deployment for this device with `pst cloud-deployment`. The SDK exposes the selected deployment and lets extension commands use the signed-in Cloud account for workspace requests.
- 657e2de: Add `SettingsList`, `SettingsGroup` and `SettingsRow` for settings screens: each row puts its label and description beside a switch, selection, value with an action or custom control, wires them to the control, and stacks wide controls in narrow panels.
- 5112c38: Recover keyed session submissions with durable receipts and request-correlated results.
- a180414: Themes can now choose a display typeface, a document typeface and a link color. Set `displayFontFamily` and `documentFontFamily` in `pstdio.uiCore`, and `textLink.foreground` in the theme's colors. Rich text uses the document typeface and the link color. Themes without them look the same as before, except that links in Markdown tables now use the link color (blue by default) instead of gray, like other links.
- f02ee17: Prepare optional extension-pack membership and registry-origin discovery contracts for PSX installation.

### Patch Changes

- 69085f3: Refresh open project views when you sign out, switch accounts or select a different Cloud deployment.
- 7125839: Align activity icons with their rows and show the Enter shortcut on enabled replies.
- 3cebf49: Keep extension workers on the host's runtime directory when PSTDIO_HOME is relative.
- fb68aaa: Release the message listeners of a webview that closes before it connects.
- 41cf819: Load extension views from source when the catalog directory differs from the extension's install name.

  Open large views such as the Requirement Book in the project preview without crashing the browser.

- b5e66ed: Finish workspace setup when a running extension selects a catalog tool.
- df9d82e: Pressing Home in a long conversation now goes to its first message, after clicking message text or with a control in the conversation focused. Before, it could stop partway down while earlier messages were still loading. Home inside a scrolled tool output still scrolls that output, and in a conversation with nothing to scroll it no longer stops following new messages.
- f219a0f: Keep the chat draft focused during attachment uploads, left-align user message details, and hide assistant message actions before tool activity.
- d203c27: Add optional placement before or after a target to native chat queue move actions.
- 15052fa: Open the file picker directly from the Image command and display picked or dropped images inline in notes and tickets.
- 0bff08c: Keep collection titles visible when badges overflow, reveal clipped navigation labels, and open existing Planner tickets in Side.
- 86aff85: Retire the standalone Remote Workspaces extension and its dedicated dashboard launch flow. Use Relay to access work on enrolled devices.
- 45402e5: Recognize idle terminals in Cloud workspaces and reject linked harness state directories on sandbox filesystems.
- 6abcbfb: Keep the chat input compact: one device and workspace menu, attachments, model controls and send in a row under the message, a focus tint instead of an outline, and user message details under the bubble on hover.
- a2075f8: Install published pack members when adopting a reviewed provider, replacing a shared pack, enabling configured defaults or selecting a pack's agent, while preserving private sources and retryable completed members.
- eeb06d9: Keep the Sessions sidebar selection consistent when opening it from different pages.
- 8466fbc: Keep the Copy code button behind overlapping floating panels.
- d2cafd9: Group Cloud and Teams settings, preserving built-in Cloud controls when available. Register team projects before preparing tools, and display verified Google and Microsoft account emails beside Sign out. Keep legacy Cloud controls on hosts that do not yet provide them. Keep global Settings open through temporary layout changes while team access refreshes.
- da0bbfe: The Implement ticket dialog closes when the dashboard accepts the action. If the result is uncertain, System activity shows one recovery entry for the ticket.
- 7e19318: Send a draft directly to a supported running response with Command+Enter or Ctrl+Enter. Queued messages appear without a sending label.
- 4a4fac0: Drag the sidebar, Side Panel, and Bottom Panel dividers inward from the edge to reopen and size them.
- 9b63225: Explain why an extension import cannot be found, name imports Prompt Studio lost from its prepared copy, and log the full report of a failed extension install.
- a2075f8: Keep explicit catalog Git branch installs working after successful PSX discovery, while ordinary installs keep using the registry and registry-only tools still require a local development source.
- 404d702: Keep extension reads and confirmed quit responsive when a running command delays an index update. Expose the oldest pending extension refresh in runtime diagnostics.
- 573b037: Move feature switches from Settings to the Prompt Studio Dev status bar widget, hide Teams and Managed Extensions by default, and expose workbench commands to read and update flags.
- 880b60b: Keep retired harness workers stopped when a reload and an extension upgrade run together.
- 8c9e878: Allow extensions to declare fixed HTTP endpoints so users can connect by entering an API token. Display four asterisks for saved tokens on those connections.
- 44bc2bc: Show shared actions at the right of fixed workbench tabs and keep the selected tab visible as the panel narrows.
- 8153ff3: Keep closed workbench panels flush with a narrow drag-to-open strip, preview a dragged panel at its docked size instead of showing edge drop zones, and place the panels directly under the project tabs.
- fff0803: Keep file recovery actions beside their error message so the Side launcher does not block Retry.
- c610666: Keep the "No harness available" warning for harnesses that are missing or not installed, but hide it while a slow or restarting backend leaves the availability check unanswered.
- a2075f8: Preserve the managed upgrade path for historical catalog Git installations after PSX discovery, including installations recorded as local paths with official Git provenance.
- 53fce65: Enable Terminal and Workspaces when Coding is selected and keep unselected optional tools off in new projects, even if they are installed.
  Show the project defaults alongside selected tools in the onboarding preview.
  Bundle ready-to-run default extensions to speed up project creation.
  Open onboarding while the project folder finishes setting up.
- d3e7a6c: Open standalone and tabbed pages in their declared layout when selected in the Sidenav.
- b079d36: Keep extension upgrades working when a desktop update replaces the executable while Prompt Studio is running.
- fdcd76b: Keep replies readable when saved conversation history repeats a message ID.
- fa4d68a: Move through tabs, trees, boards, tables and pickers with one Tab stop, arrow keys, paging and type-ahead.
- 07efc71: Deprecate the unused restricted-session declarations. Use normal session submissions and bounded history for ordinary reviews.
- e7cb127: Remember the desktop language and translate workbench controls in all eight dashboard languages.
- a991a93: Making a project local clears its pending Cloud download. Other devices with a pending personal copy show Local when they receive the updated project list. Choose Make local again to recover a project already stuck on Downloading.
- 2c8d04e: Use the qualified PSX registry for compatible extension installs and independent updates in stable builds.
- e5bd804: Render editable native resource-list boolean properties as labeled On/Off switches.
- 005ae81: Let Activity hand-ins and reviews omit the Git revision, so projects without Git can hand in and review work.

  Reply to individual Activity review findings and resolve each discussion after addressing it.

- 2e36f91: Update dashboard and standalone extension dependencies to patched versions of Zod and cross-spawn.
- 03abd4d: Add help to Planner workflow settings, align the reviewer model picker, and default the automation limit to eight tickets. Planner uses Done, Blocked, In Progress, and In Review for new workflow configurations.
- e594bfb: Make Send answer a primary action, align user avatars and timestamps, and make project search and keyboard highlighting work in resource pickers.
- c163678: Preserve loaded Cloud Control logs and retry from the same point when a workspace read is interrupted.
- 88fd3f3: Load sandboxed extension views in the Prompt Studio project's Cloud preview using the authenticated dashboard session.
- 1d0c931: Keep typing responsive in long chats and reduce repainting of settled messages during live replies.
- 2c7f231: Let native chat hide response activity between turns while keeping Stop and follow-ups available.
- 7ca2b00: Rename notes and folders in the navigation tree, name new items inline, and keep the destination folder open.
- b000b8d: Allow session submissions to atomically guard several extension records before admitting new work.
- 02b47f7: Keep verified task identity and command inputs out of extension middleware control.
- 2c458ef: Retry workspace cleanup when a late file write temporarily blocks project deletion.
- 96a30a1: Keep Cloud projects connected when the device clock is wrong or the relay connection goes silent, without restarting the app, and log relay connection failures by default.
- 4d2dc55: Show a reload button at the bottom of the extension view when its backend or a dependency needs to be reloaded.
- 538e601: Keep extension reloads responsive while a preparation worker releases the cache lock.
- 0f5748f: Keep saved credentials across verified extension updates from the same registry when the requested environment names stay the same.
- 6db978d: Remove the session instruction API from nightly and preview builds. Extensions can write AGENTS.md in their own workspace and submit tasks with its workspace ID. Upgrades keep session history and receipts. Pending work that depends on retired host instructions fails so it cannot run without them.
- 7e19318: Show queue merges and reorders immediately, accept another drag while a change saves, and refresh only the queue after an edit.
  When a send is unconfirmed, keep the text in the composer and let people resume sending from the conversation.
- 0f5403b: Restore the localized center-alignment action for the Side Panel and its launcher.
- f8fef63: Keep files dragged from folder previews in the chosen tab tray without replacing its page.
- eeb06d9: Remove Agent Reports from the catalog, onboarding and extension packs while keeping saved evidence intact.
- 80ad704: Open files selected in a workspace preview in the existing tab while keeping its folder page and pin.
- 41a2c5f: Show only individual extensions on the Extensions page and preview the tools in each selected onboarding pack. Skill Browser and Artifacts are now optional installs outside the Coding pack.
- b814dbf: Keep session history downloads incomplete and retry when a conversation log has not reached its published head.
- 2868c36: Let extension navigation entries show a New activity dot when their resources have unseen changes.
- 5b1ed24: Allow project Settings forms to request masked credential fields and validate changes before Prompt Studio grants access. Save credentials in the host credential manager. Keep unsaved settings paired with their original revisions across refreshes.
- fbf7406: Keep older messages steady when scrolling through a long conversation for the first time.
- 99aac9b: Keep a project's sessions usable when an extension upgrade stops a harness worker during its cleanup.
- 63c0735: Keep navigation groups collapsed when revisiting a subnavigation, preload themed status widget details, and size the quota widget to the readings it has.
- 5eafd11: Allow data tables to use caller-owned page controls and controlled search; expose the shared expandable view search field.

  Use a single overflow icon for table row actions and keep its cell from adding a truncation ellipsis.

- 23e768c: Prepare durable session admission receipt storage.
- cf26cf7: Expose host-verified owner, session request and automation identities to extension commands.
- 1071d36: Keep extension webview pages visible in native dialogs by giving them the same bounded viewport as file and table pages.
- 48efd87: Show Workbench connection interruptions and blocked views in System activity.
  Summarize failed changes in Activity and open their recovery controls through a single Review change button.

## 0.51.0

_2026-12-08_

### Minor Changes

- 3aec455: Open projects and workbench tabs in separate desktop windows.
- fc6277e: Remove Cloud folder copies, `.pstignore` and the `pst projects folder` commands. Cloud syncs project data and `.pstdio` files only, and leaves `node_modules`, `.git`, `.DS_Store` and `Thumbs.db` on each device. Opening a Cloud project on another computer now clones its git remote or starts an empty folder, which also works on Windows. If you relied on a folder copy, restore it with your current version before you update: this version can no longer read it and deletes its local cache. The SDK folder copy methods are deprecated and always reject.

### Patch Changes

- 2b4e41d: Keep loading board tickets after Archive all cannot be confirmed. A failed read after the archive no longer stops the board from loading the rest of its tickets until the window is reloaded.
- 51a4e71: Show either the running command or thinking on the live activity line, display command counts with expandable results that omit commands already shown in their titles, and reveal timestamps and message actions on hover or keyboard focus. Show workspace activity while reading older messages and mark new arrivals in the transcript.
- ea98695: Browse available extension contributions from published preview data without running the extension.
- 6dfe4c4: Turn on Cloud sync for a project with a very large extension owner without freezing the app or losing the project. The first upload now reads records in short steps and no longer rewrites every record when Cloud accepts it, and a database statement that is too large fails on its own instead of hiding every project until restart.
- 51a4e71: Show whether the agent is thinking, running tools, or responding. Give Codex tool activity readable labels and icons, and display native collaboration events in live and restored conversations.
- 7929c2b: Resize data table columns from their dividers, reorder them by dragging headers, and select the active sort again to clear it.
- dcb9205: Let conversation observers receive transcript and run updates across turns on the shared stream.
- 8528434: Use upstream editor and menu fixes and keep focused Canvas controls in view while overlays open.
- 15526bb: Restore document focus after command navigation and keep context menus usable after closing a dialog.
- 0517964: Delete the data that Cloud folder copies left behind. On each start, Prompt Studio empties the signed-in account's old folder copy catalog in every project on the relay, so relay cleanup can remove the encrypted folder files, including `.env` files and `.git`. It also deletes the local catalog records on this device.
- 9f82cb0: Move Extension Lab from the built-in catalog to the Prompt Studio repository’s local extensions.
- c2384ff: Allow retained extension webviews to finish loading in the background when navigating to another page.
- 8d69674: Reveal local chat file links outside the project in the system file browser.
- 46de84d: Keep the workbench responsive when sessions change by invalidating scoped queries without scanning the whole query cache.
- 8ced7fe: Start Claude Code, Codex, OpenCode and other programs that extensions bundle on Windows, even when Prompt Studio or the extension lives in a deeply nested folder.
- 7ff7345: Show each submitted Claude goal once when opening its conversation.
- 85c2f5e: Verify release-managed Git extensions against the packaged source commit and support operator-signed remote catalogs.
- 7bba403: Report the exact commit when merging a workspace and keep cleanup and merge hook failures separate. The workspace provider removes verified merged checkouts without forcing deletion.

## 0.50.1

_2026-12-03_

### Patch Changes

- 18ce18f: Align native page and tab header controls to the trailing edge.
- 1bae0bb: Include the Prompt Studio website and logo in OAuth client registrations for extension connections.
- 02f468e: Center short tab labels and Markdown checklist checkboxes; Shift+Enter in a Markdown list item continues in a plain paragraph after the list, and items indented with Tab save nested under their parent. Activity: Enter sends and Shift+Enter starts a new line, replies open from a Reply button in a popover, placeholders start at the left edge, and comments from this device show an avatar.
- 7ea57b8: Opening a Cloud project on another device asks where its files go. Download (or Open, for a project that already downloaded) creates that folder, suggested as `~/Projects/<name>`, and restores another device's folder copy there, or clones the project's git remote, or starts it empty. `account.downloadCloudProject(id, { folder })` takes the same choice.
- fd0bd3e: Show when extension sign-in fails in the browser so people can retry from settings.
- 607bfc4: Reconnect webviews after their viewer reopens and add a language picker under Appearance.
- ff68389: Copy link confirms in its own menu item instead of showing a notification, and the project browser no longer shows a Projects heading.
- 982f0d9: Add Copy link to Sidenav action menus for pages and web links.
- 5b9b9ad: Allow projects created locally to be deleted offline or while signed out of Cloud.
- ff68389: Empty panels offer Open session (and Open note) to search existing items and open one in that panel.
- d5e1499: Keep agents available after a harness worker fails to stop. The failure is logged once instead of breaking every later conversation action until restart.
- 06966e0: Label the chat interrupt button consistently across conversations.
- 8ac8903: Skip related record lookups when the selected fields do not need them.
- 5fe93d8: Keep notes and other project files available after workspace setup recovers by skipping redundant setup retries.
- c45bcc2: Open and refresh conversations from this computer in Cloud projects without "Resource device is unavailable."
- ff68389: Overlays can leave their title header and close button to the view, so the project switcher opens without a Projects heading.
- 445347b: Customize direct keyboard shortcuts in Settings and restore individual defaults.
- 3815db0: Keep the current Cloud file upload confirmation when an older transfer finishes later.
- d646745: Preserve offline edits when another device moves a collection. Collection indexes can include both record addresses during a migration.
- ffdcbee: Publish this computer's new sessions to Cloud while it is still downloading other computers' session history.
- 9661489: Show a static Cloud sync indicator, reopen closed tabs from their panel, and group the Planner timeline by ordinary ticket tags while keeping milestone settings. Conversation errors fill the message width and remain visible without a dismiss action.
- ff68389: Rename dialogs confirm with Rename instead of Run, and the system notice icon matches other status bar icons.
- 8b6851e: Respect saved placement for extension navigation items in nested sidebars.
- 94e8265: Resume an interrupted first Cloud upload for an extension with many files, and stop sending files the relay already holds again or encrypting them under new IDs.
- ff68389: The Divider slash command inserts a divider, the conversation outline fits the full height without a scrollbar and shows its tooltip at once, and Rename view and Insert image accept Mod+Enter.
- ff68389: Right-clicking a Sidenav row shows that row's actions, Hide, and Open in side panel instead of the Sidenav background menu.
- 12b992b: Stop cloud access renewals from rescanning unchanged extension files, which kept the backend database busy in synced projects.
- 9810508: Let status-bar widgets and their popovers follow the active mode, page, and content view through the optional `statusBarContext` host prop.
- 1f1f959: Show the page breadcrumb above a separate tab tray on tabbed pages.

  Allow a page to keep Main limited to its declared static tabs.

- cc3b4a9: Keep a terminal connected and showing its output after switching to another desktop project tab and back.
- 9be4dd8: Tree lists keep long labels inside their container, so trailing counts stay visible instead of being pushed out by a wide row.
- 1df3089: Open tool-heavy sessions without rendering off-screen reasoning and tool calls.

## 0.50.0

_2026-11-30_

### Minor Changes

- eebf28f: Let extension connections use browser sign-in and keep authorized REST and MCP reads available to scheduled commands.

### Patch Changes

- 09ba5b8: Offer Agent Quotas in the extension catalog, off by default: the status bar shows how much of the selected agent's 5-hour and weekly allowance is left, colored by a forecast at the current pace, with every quota window and a harness dropdown in its popover.
- 76336ba: Keep escaped placeholders and dollar prices editable and recognize adjoining formulas in Markdown notes.
- 4fc73d1: Show OAuth connections in extension settings so project members can connect, reconnect, and disconnect in their browser.

  Allow extension connection checks to send protocol headers such as an API version.

- ba39448: Keep extension backends from opening console windows in Prompt Studio Desktop on Windows.
- a8697b6: Keep a late cursor reply from showing a connection error after reopening a Markdown editor.
- 5011c17: Update note checkboxes immediately, use Enter to toggle a focused checkbox, and hide floating Side Panel resize handles during snap drags. Allow a standalone resource page to reuse its viewer when switching resources.
- c2dfa08: Keep installed extension commands available after an additive extension API update without reinstalling their dependencies.
- fbb8d7c: Keep the accepted native command result visible when a conversation refresh overlaps submission.
- 8aeb288: Keep the session composer editable while a message sends so you can draft the next one immediately.

  Make web URLs in alert titles and messages clickable.

- 4d22147: Keep the upgraded extension active when a background scan finishes with its previous version.
- af86656: Avoid forcing layout while mounting overflow tooltips so newly opened views can start loading sooner.

  Avoid reading unused inherited indentation while clearing zero indentation in the host Markdown editor.

  Apply region focus requests before replacing mounted content while preserving keyboard mode, focused child editors and complete focus context.

- dbc63ab: Speed up the 0.49 upgrade for local projects with unsent edits.
- 91d0798: Focus newly opened Markdown documents so you can start typing as soon as they are ready.
- 3501bae: Reconcile a panel’s first invalidated data read promptly while keeping repeated background reads bounded.
- 86c7f30: Pin sessions by dragging them to Pinned in the sidebar.
- 1a031fd: Keep saved conversations readable when an agent CLI is missing or its connection closes.
- 4f581f3: Open older projects with divergent extension records and preserve local edits when saving after the upgrade.
- d3ba75f: Keep updates from independent chat tools visible when an action changes composer controls.
- 2796cc2: Reconnect Markdown editors after a closed text session and show readable errors while preserving unsaved edits.
- 661c230: Retry an extension folder install after fixing its files without dropping the folder again.
- 26ad591: Refresh the affected sidebar contribution once after a command announces a change.
- 6fb6e5e: Start loading an extension panel’s JavaScript while its webview connects.

  Serve published panel assets while dependency fingerprinting and replacement builds run in the background.

  Use Bun’s resolved browser inputs to reduce first-time preparation for source-backed panels.

  Reduce repeated relationship checks and metadata reads when a bundled Planner panel opens.

  Load Planner request and Auto Build dialogs on interaction, and avoid rereading saved-view schemas for ticket windows.

  Reuse declared webview entries across a panel’s chunks while retaining source admission and per-request publication checks.

## 0.49.0

_2026-11-29_

### Minor Changes

- 4ce70b9: Sign in to Prompt Studio Cloud with a personal Microsoft account or a work or school account using the SDK or CLI.
- 43f79ed: Create a team and sync its first project across your computers.
- 1fd4c3c: Add scatterplots, ring charts, custom dashboard content, and page-owned dashboard toolbars.
- 0af6825: Edit dashboard widget descriptions and chart colors. Prefill custom widget headings and keep Cancel and Apply on the right.
- bb732e9: Add outcome-aware device saves and live resource actions in native document menus.
- d7407f0: Move the extension API to 0.6: issue automation tokens with independent retry histories and allow explicit device or project credential scope. Revoke a saved global or shared sign-in by origin through the SDK.
- bce3bc0: Move the Side Panel with consistent drop feedback or free positioning, resize from the available top corners for its alignment, and choose the bubble visibility and default panel in Appearance settings. Move the complete Bottom panel into a closed Side Panel while preserving both trays and their drafts.
- aa1d78b: Add desktop team invitation codes, full project-member capabilities and owner-managed extension policies to the public account APIs.
- aa1d78b: Invite people to Cloud teams, inspect incoming links, and manage team membership.
- d7bb3ed: Show the animated Prompt Studio logo while pages, panels and dialogs load, with new `LoadingState` and `LogoLoader` components; the action bar, navigation and status bar show skeletons instead.
- 26262f1: Preview, complete and cancel numeric property gestures with mixed values, units and retained authored drafts.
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

- 5f14c0b: Keep extension upgrade controls clickable beside search in the Extensions header.
- 34eaf29: Start an agent session with optional instructions when an extension upgrade needs help reconciling local changes.
- f7e08bd: Load a fresh canvas preview when returning after leaving during loading.
- a6c7d4a: Avoid duplicate artifact refreshes when directory timestamps stay unchanged across writes.
- 5157252: Start new sessions on an enabled harness when the remembered one was disabled, and hide **Review published version** for local copies the review cannot keep.
- c272a00: Stop a process-mode extension worker that hangs for 60 seconds or uses more than 2 GiB of memory, and pause restarts of a worker that keeps failing.
- 64c1869: Speed up legacy storage upgrades and require an upgraded project to open and save an edit within 20 seconds before release.

  Fresh installations use one generated 0.49 database migration. Installations on 0.46, 0.47 and 0.48 can upgrade directly. The upgrade automatically updates incompatible, unmodified first-party tools from their recorded official sources.

  The 0.48 → 0.49 upgrade treats every project as local. It keeps current records, local edits, documents, attachments, saved recovery points, and unfinished uploads with bytes on disk. It discards deleted record rows, prior save IDs, sync markers, and completed transfer entries. A retry using a 0.48 save ID is a new request. The batch importer leaves a recovery copy of the previous database beside the active database with the suffix `.before-0.49`.

- 0ea67fc: Close Planner's delete confirmation immediately while the ticket removal saves.
- 12035b1: Keep command palette resource searches active while views refresh.
- 25be844: Preserve explicit process environment grants for workspace providers and agent harnesses.
- d51d8c5: Let native chat providers opt into browser-local drafts through additive extension API 0.5.1 while preserving existing provider-managed persistence. Acknowledge recovered input only after every body is saved in durable browser storage.
- c272a00: Bundle extension backends in a separate process with the extension's allowlisted environment, so bundler macros no longer run inside Prompt Studio with its secrets.
- d7407f0: Preserve device identity and scoped settings during storage consolidation, and keep host credentials private while supporting device and project sign-ins. Preserve saved and built-in board defaults during table consolidation. Retain automation token identity and run history when consolidating ownership. Give each automation token its own retry history and remove grouped-token issuance.
- 2e38d7c: Report a cancelled automation run as cancelled only after the remote workspace it started creating has been cleaned up.
- aaf35b1: Keep a conversation stopped when a previously queued scroll event arrives after following is disabled.
- fa48258: Preserve conversation transcripts when drafts are saved, restore clipped breadcrumb tooltips, bound floating tree menus, and close completed action dialogs before navigating away.
- 902f5eb: Dismiss any item in System activity and use the Recover changes command to find dismissed recovery details.
- e514d24: Continue recovering and activating other projects if one project's workspaces cannot be inspected or reconciled during startup.
- 9303acc: Show occurrence counts for repeated polling prompts and errors in session chat.
- 6efc0a7: Remove the extra launch screen and use existing desktop recovery for dashboard render failures.
- 008afcf: Prompt Studio always runs its database in a separate thread, so long queries and bursts of writes leave requests, health checks, and cancellation responsive. This replaces the `PSTDIO_DATABASE_WORKER` setting.
- 30c1e14: Open the desktop workbench after long database upgrades without asking the user to retry.
- a43ebcf: Offer downloaded desktop updates through a movable status-bar widget and confirm before installing and reopening Prompt Studio.
- 0ea67fc: Keep clipped Kanban cards whole when dragging and wait for earlier moves before running a column action.
- 02b5121: Processes that a process-mode extension starts itself now stop with its worker, also when the worker crashes or is stopped for hanging. Each worker's exit code and peak memory are recorded in the runtime diagnostics.
- 33919ed: Add a private worker process that can run extension backend code outside the API process. Extensions do not use it yet.
- 67b1781: Every extension backend now runs in its own worker process. Prompt Studio no longer imports extension code into its API process, and `pstdio.backendRuntime` is no longer needed: packages that still set it load unchanged. `pst extensions check` no longer warns about the in-process runtime.

  Workers start only when a handler first runs. Prompt Studio reads each extension version's contributions once and keeps them, so a restart with unchanged extensions starts no worker until one is used.

  What changes for extension authors:

  - Backend `process.env` is the environment that started Prompt Studio without its credentials: `PSTDIO_` names containing `TOKEN`, `SECRET`, `KEY`, `PASSWORD` or `CREDENTIAL`, anything starting with `NPM_CONFIG_`, `NPM_TOKEN`, `NPM_AUTH_TOKEN`, `NODE_AUTH_TOKEN` and `BUN_AUTH_TOKEN`. Code that read `PSTDIO_API_TOKEN` from `process.env` no longer finds it; `PSTDIO_HOME` and other settings stay. Provider keys, proxy and certificate settings are still there.
  - Module state is no longer shared with Prompt Studio or between workers. Values on `globalThis` stay in the worker, and a worker that stops after 10 idle minutes, crashes or reloads starts with fresh module state.
  - Contributions are read once per extension version, and a worker that reports a different definition than that first read is refused until the extension is loaded again. Compute values that depend on the time, the environment or other changing state in handlers instead.
  - Handler arguments and results cross a process boundary. Functions, promises, streams and handles keep working; class instances arrive as plain objects.
  - Cancelling a call settles it at once, without waiting for cleanup the handler still does in the worker after its signal aborts.

- 34eaf29: Show extension upgrade conflicts in an error popover with Resolve and offer local, published, or agent-assisted resolution.
  Only offer Upgrade all when multiple updates can run, excluding paused and active upgrades.
- e00cf5a: Keep Prompt Studio responsive while an extension writes in bulk. Core database work now goes ahead of queued extension work, extensions take turns, and long bursts pause regularly so health checks, cancellation and other requests are answered. An extension already running 256 commands gets an `extension_overloaded` rejection for new ones before they start.
- be73848: Extensions can list host environment variable names in `pstdio.processEnvironment` and pass a granted value to one child with `envFromHost` on `ctx.process.run`, `runOrThrow` and `spawnDetached`. You allow names per project and extension source in the extension's details or with `pst extensions permissions`; changed source needs a new grant, and revoking stops the children that received the value. The host no longer reads `PSTDIO_EXTENSION_PROCESS_ENV`.
- 088e5eb: Extensions running with `pstdio.backendRuntime: "process"` can pass callbacks to host APIs and use returned handles and streams, including `storage.migrate`, `storage.observe`, `storage.log`, session streams and connection streams.
- b901e66: Extensions running with `pstdio.backendRuntime: "process"` can use `storage.positions`, `storage.assets`, `urlFor` and `records.id` inside `storage.scope(...)`. A process-mode extension's worker stops after 10 minutes without calls.
- c272a00: Harnesses can run with `pstdio.backendRuntime: "process"`. Session handles, promises and handler results now cross the boundary and stay valid while the host holds them.
- c272a00: Workspace types, text sources and resource hierarchy providers can run with `pstdio.backendRuntime: "process"`, including `ctx.localDirectory()` for workspace providers.
- c272a00: Process-mode harnesses keep their event stream and approvals after `start()` returns. A call cancelled before it reaches the worker no longer runs. A busy host no longer stops healthy extension workers. Extension bundling stops after 2 minutes instead of waiting forever on a stuck macro, and output printed by macros no longer breaks it.

  Cancelled process-mode calls settle promptly and release their handles after cleanup. Harness operations keep synchronous event access, and closing a process output reader releases pending reads.

- e1639f1: Extensions running with `pstdio.backendRuntime: "process"` can use resources, files, workspaces, sessions, activity, notifications, automation, process runs and the other data-only `ctx` services.
- c272a00: Extensions running with `pstdio.backendRuntime: "process"` can open terminal sessions with `ctx.terminal.openSession`. A host call that is still running when its handler returns now delivers its result instead of failing.
- e1639f1: Extensions can set `"pstdio": { "backendRuntime": "process" }` to run their commands, middleware and hooks in their own worker process, so a slow or CPU-heavy extension no longer freezes Prompt Studio. Harnesses and workspace types are not available in this mode yet.
- 323ad8f: Extensions can start a host-owned child with `ctx.process.spawn` and talk to it while it runs: write its stdin, stream its stdout and stderr, and kill it. The child belongs to the call or to the enabled extension, runs on the selected workspace, and goes through a remote workspace provider's new `spawn` method when the workspace is remote. Harnesses can read files on a session's workspace with `ctx.targetFiles.readText`. Both work in the process runtime.
- 34eaf29: Show extension upgrade review controls immediately and report confirmed registry install failures with their cause.
- 008afcf: A process-mode extension gets `extension_overloaded` past 4,096 regular host calls in flight. A bounded reserve lets cleanup calls release work at the limit.
- 378dee6: Avoid repeated relationship scans when opening a large Timeline for the first time.
- c3c398c: Keep extension removal independent of unrelated tool loading, stop inspecting removed source folders, and serialize confirmed desktop shutdown.
- 0ea67fc: Keep Planner moves, column counts and ticket deletion optimistic. Load the first board page independently of filter counts and preserve loaded pages when switching between board and list.

  Show skeleton rows during list pagination, inside groups with unloaded items.

- 0ea67fc: Keep optimistic Kanban changes visible across navigation and show whole-view totals in paged filter pickers.
- 9469636: Keep a chat's reading position when its panel is hidden while the conversation is still scrolling.
- dadd665: Add `ctx.diagnostics.capture`, which lets first-party extensions profile the Prompt Studio API process and trace its runtime operations from their backend workers.
- 29f5248: Remove, move and edit queued messages without waiting. Changes show at once, run in order, and no longer lock the queue or show "Updating the queue…". Approvals and Stop no longer show a progress line either.
- 07aa4c0: Recover project folders on Intel Macs using the correct native directory entries.
- 79b5149: Keep panel resizing under the finger that started the drag when another finger touches the screen.
- 40c79f8: Show a board as soon as its first page loads, instead of waiting for a second read when the page describes new fields.
- 2ed45d3: Preserve local extension edits when a managed upgrade encounters a changed source or an active local copy.
- c519937: Keep tools installed from a prebuilt release loading after Prompt Studio updates, instead of failing to rebuild them without their dependencies.
- a663f9f: Refresh installed source extensions when scoped dependency packages are added or removed on macOS.
- 328fb5d: Switch between open session tabs without rebuilding their conversations; return to the latest reply only when something new arrived.
- 2c01704: Open shortcut-created tickets after the current page refreshes, keep the exact title draft after a rejected rename, and show native command refusals beside the retained input.
- 8297693: Run the newly accepted extension after an upgrade even when an older source inspection is still in flight.
- 8707810: Open a linked resource in only one panel by comparing its declared owner and project before its tool has confirmed the link. Preserve saved tabs and keep resources from different owners, projects, and documents distinct.

  Keep the live viewer and its follower panels mounted when the owner refreshes a pasted link's title and metadata.

  Preserve each codec-defined revision and retained follower when reopening links or restoring a project.

- 1c8b09a: Hide placeholder avatars for local users in chat and Activity while preserving named participants and action icons.
- 0eed063: Show the Microsoft account email or sign-in address in Cloud settings and account details without requiring another sign-in.
- 0ea67fc: Keep saved Kanban moves visible when returning to a board that is still refreshing.
- 4b77de9: Make native resource actions available again after they finish.
- 1c8b09a: Keep Sidenav level navigation independent of Main content, hide redundant resource menus, and improve floating Activity sizing, scrolling, tooltips and first-launch attached Side presentation.
- 7afa556: Make session cleanup reads reliable, expose conversation exports and Planner template provenance and reset, and document failure-preserving CLI pipelines.
- 4444cbf: Keep case-insensitive related-record lookups indexed while preserving unique matches and query execution guards.
- 4c4b384: Open newly saved tickets directly from the creation form while the board refreshes and attachments finish uploading.
- 3c9f594: Read device seed identities once for a batch of personal-history record edits.
- b9d46b0: Load more Kanban cards and list rows automatically near the end of the visible content.
- 0ea67fc: Show skeletons for Kanban pagination and pause them while cards move.
- 220d89a: Show webview edits within seconds while a background webview check is running, instead of restarting extension preparation for every step of the edit.
- e461132: Keep queued follow-up messages available when stopping an active run, without restarting the stopped session.
- 889efc0: Keep keyboard focus on a Workbench panel header when a restored terminal finishes loading.
- 4596264: Removing a project while extensions sync cleans up its leftover attachments, preserves existing user installations, and lets startup continue for the remaining projects.
- 8e8d485: Publish newly written sync index pages with their validated edges in one step.
- 64bb034: Close the idle desktop once its runtime accepts shutdown, and keep macOS extension file watches from delaying tool preparation.
- 16b4a08: Keep board columns and status choices intact when views share or restore query results.
- 841304e: List extension storage files without failing when another caller deletes some of them during the listing.
- 11e745c: Let harnesses finish releasing their resources before Prompt Studio stops their backend workers during shutdown.
- c237d96: Open existing projects faster by starting the database worker earlier, loading bundled locale data as one resource, and collecting unreachable files during idle time.
- f913272: Stop tool-definition processes when extension preparation is canceled, preempted, or shut down.
- 174eb91: Expose pending relay routing so session catch-up validation waits for initial subscriptions.
- 9447f92: Keep workspaces usable when an enabled local extension skill asset temporarily disappears.
- b79962d: Close extension file watches during app shutdown before stopping their preparation worker.
- c272a00: Fix extension reads that could stop responding under heavy load, by yielding between read bursts with a timer instead of `setImmediate`.
- 307030e: Keep watching extension source files after a forced reinstall.
- 188f2b3: Preserve saved projects when upgrading a database that already has record count indexes.
- 95acad1: Keep catalog-installed project tools upgradable after folder discovery and prepare core extension runtimes for faster direct upgrades on Apple Silicon and Linux.
- ecda0ad: Refresh source extensions when macOS misses an installed dependency change.
- 5e1dc4a: Refresh an extension upgrade comparison after local files change and keep saved choices available for review.
- d51d8c5: Remove the misleading notice from native chat draft recovery.
- 53b946f: Remove the saved sign-ins list from the Extensions pane.
- ea3ceba: Show the first tree results when the search query changes.
- 2635943: Speed up upgrades from 0.48 by restoring device history with its final local state in one pass.
- f516cb1: Restore older saved panel layouts when opening a project or the Extensions page after an upgrade.
- fadc095: Restore private CLI discovery for prebuilt Codex, Claude Code, and OpenCode harnesses on demand.
- 308e6c0: Restore the saved page once tools that load after the project opens, such as upgraded tools, register.
- ce8dca2: Keep modal drafts open when Escape closes a just-opened popover.
- e6ff27b: Keep verified webviews available after an extension upgrade and rebuild them when local source or dependencies change.
- 6e39e49: Keep the final output from Windows terminals when their shell exits.
- e7ac288: Open the workbench before cleaning up legacy dependency markers and unused document files. Keep document room indexes small by indexing only linked rooms.

  Register extension queries as metadata and retire their old per-project database indexes during maintenance.

- b546a6f: A native command that fails after it started puts its text and files back in the composer again, ahead of anything typed since. The `recoverDraft` chat stream event stays and now only returns that input; there is no restore prompt. The opaque `draftClientId` parameter routes failed input only to the invoking retained native owner, including its reconnects and authorized new-session replacement.
- c31bd6e: Keep Cloud project recovery from restarting a copy the device is already downloading or has downloaded.
- 962fa6d: Update i18next and Claude Code to patched releases and require Claude Code 2.1.251 or newer.
- ea1c5f3: Make extension upgrades faster by serving verified release webviews directly from the prepared cache.
- b697943: Show compact sender avatars alongside message actions. Click a session avatar to open its conversation. Outline marks animate on hover and focus.
- 80fce4d: Reopen closed sessions at the latest reply and run queued follow-ups in the order shown after reordering.
- 89529ff: Deliver replies queued after a running session has become idle.
- f7e08bd: Switch between canvases faster by sharing preview assets and project fonts, and keep the two most recent designs live.
- d05e67a: Show the full label in a tooltip when hovering over a clipped workbench breadcrumb.
- 16b4a08: Use registered resource icons consistently and allow tool updates when stored record identities are long.
- 0ea67fc: Keep loaded Kanban cards visible during saves and continue loading more cards as you scroll.
- 563f097: Keep the desktop responsive when opening Sessions or reconnecting a project with archived conversations.
- e3cdb48: Restore saved activity logs in batches and prepare bundled tools during database migration. Allow two extension preparation workers on three-core hosts with at least 6 GB of memory. Keep the first ticket read available while checking webviews and reduce repeated database reads when a Cloud project first reconnects.
- 02b5121: A dashboard or client that falls behind on the sync stream now gets a fresh snapshot instead of making the host queue every update in memory.
- 8ca73d3: Build independent receipt index pages concurrently so Cloud checkpoint saves keep up as retained history grows.
- aa1d78b: Allow project members to publish ordinary shared extensions while reserving required extension policies for the team owner.

  Show native project and shared-source restrictions in extension controls, preserve them during saves, and keep team-managed packages out of bulk upgrades.

- 2ae8f11: Shared text editors reconnect after a dropped connection even when the server has not yet noticed that the old connection closed.
- 00c4ba5: Open logs and other non-prose files in the code editor instead of the document editor.
- 9dd9fff: Dismiss popovers and tooltips when navigating away from retained views. Preserve unfinished popup fields when a retained workbench is suspended.
- 1cec63b: Upgrade unchanged catalog extensions rediscovered in their original installation folders. Show conflict resolution when a comparison confirms local edits and offer a version choice when the original files cannot be verified.
- 76c96f8: Keep Canvas previews current when macOS omits an artifact notification after a rebuild, and keep document sync running if a mount watch cannot start.
- d92b0e0: Pass Windows profile directories to extension processes and let users grant additional host environment variables to individual extensions.

## 0.48.0

_2026-11-21_

### Minor Changes

- a1eb6ac: Add opt-in resource Activity with synced discussions, confirmed agent handoffs, evidence attachments, and revision-bound work outcomes.
- 1b443d1: Let extensions number up to 100 resources of one kind in one call with `ctx.resources.allocateMany`, and keep numbering fast in projects with hundreds of numbered resources.
- 2456a14: Keep collection views bounded by default with indexed queries, global summaries and resource-safe paging. Hold column-action refreshes until their writes finish, retain loaded views during reconciliation, and yield repeated background queries without delaying required reads. Batch native text metadata during bulk property saves, and reconcile unchanged extension notifications without repeatedly restarting installation.

  Support complete-record root projections and derived root conditions for record key indexes, retaining the same typed values in native and in-memory queries.

- 225fe6c: Show public and locally maintained extension sources, scope resource Activity to owning documents, and preserve grouped tree pagination.
- 62fc94e: Add an optional GitHub Copilot harness. Sessions stream text, reasoning, tool calls and token usage, resume and fork Copilot's own sessions, take steered input, route permission prompts to approvals, and load the project's Copilot instructions and skills. Home lists Copilot quotas, and plans billed by tokens show this month's token use instead.
- bedb8ee: Let extensions download generated files through the host and register view-scoped actions in native resource menus, while preserving sandbox permissions and captured resource ownership.

  Allow live resource actions to supply a bounded choice group and update its selected value without cancelling an accepted callback.

  Preserve entry stylesheets in batched webview preparation so installed extensions load their icon fonts, and rebuild incompatible prepared revisions after host upgrades.

- 3b41d41: Use shorter first-party extension identities while preserving historical commands, project data, saved views and encrypted sync streams.

  Remove extension-defined global CLI shortcuts and the `globalAliases` SDK option. Use publisher-qualified commands; historical namespace migration paths remain available.

- aff0cbb: Let extensions move a deprecated storage collection to records in one migration step with `migration.moveCollection`. Text history and editor bindings move with each item, old-format writes reach the moved records, and record indexes can select records by `keyPrefix`.
- 3539553: Combine Git workspace creation and file browsing in Workspaces while preserving existing checkout identities and shared enablement.
- df5f690: Expose collection view filtering and title-field helpers without loading React components in extension commands.
- 15029c2: Allow performance tools to highlight React renders in the current workbench window.
- 2ec885f: Support movable resource pages, destination-aware navigation and Side resource previews with one Main header.
- 3a1c8b6: Expose synced project composition and configured resource opening through public SDK and CLI APIs; allow navigation trees to share an optional foreign view.
- cca9b29: Wait for supervisor quota resets and optionally restart limit-stopped conversations after a 15-second buffer, using durable delayed automation.
- c355ec2: Allow Kanban and resource-list providers to return current filter fields and options for saved-view validation without loading rows.
- 7a29611: Configure an ordinary project default page and public resource openers; let tools own workspace presentation and remove the alpha presentation aliases.
- 95f860c: Let resource owners supply live icons, semantic colors, and accessible labels across Workbench.
- 324e652: Preserve project views and accepted actions across navigation, scope native observations to their active owners, and share presentation and resource metadata without restarting unrelated work. Read workspace totals in one Git comparison, retain renamed, staged and untracked changes, and stop cancelled summary reads without interrupting independent readers.
- 3b50550: Show image thumbnails in data table columns, sub-group resource lists with children nested to any depth, and add tags to tree rows.
- 1dea002: Show a dot beside sessions with new replies or requests for input since the last visit. Resource extensions can define which changes count and use the same workbench indicator.
- 72d3dc2: Link reusable GitHub pull request resources to tickets while preserving delivery and repair automation.
- 92fa724: Deliver the default Terminal through an installed tool, preserving workspace selection, native PTY lifetime and legacy commands and placements.
- fa0e4af: Add native action bars with saved item order and dock-aware layout, plus compact draggable status widgets with saved alignment.
- bedb8ee: Reveal clipped dropdown captions in the shared tooltip and expose native scrollbar styles using the ScrollArea theme tokens.

  Render native resource choice groups with checked radio semantics.

  Keep keyboard-highlighted menu rows visible inside shared ScrollArea viewports.

- 226fbff: Record the next backend CPU spike with recent CPU profiles, database origins and timings, and chat encoding measurements in one bounded local export. Preserve completed recording windows if the backend is interrupted.

### Patch Changes

- c5ed605: Keep the reader in place when earlier Activity arrives after Retry clears the notice above the feed.
- aa85ef2: Upgrade up to four extensions at once according to host capacity, update each row on completion, and skip workspace setup for upgrades that do not affect it.
- b5a02c8: Wait for cancelled extension preparation to stop before reporting closure.
- e03d35d: Open Prompt Studio before stale data cleanup, offer to copy logs during slow startup, and keep existing project extensions available under their historical folder names.
- eb9017f: Keep the desktop Main fullscreen exit button clear of native window controls.
- b8c6cc0: A board or resource list shown outside Main, such as a workspace's Session history previewed in the Side Panel, now queries its own resource instead of the page open in Main.
- 8e54d0f: Keep status popovers within the window and retain their webviews' natural size when hidden.
- 563de48: Open record-backed editors with fewer source reads and speed up small ordered pages filtered by a few indexed values.
- 3d9dfbc: Expose Cloud project download, device removal, and permanent deletion through the public SDK and CLI. Confirm destructive actions explicitly and use deletion receipts to follow cleanup.
- 71dcd5d: Keep dropdown choices inside their owning dialog so people can select command parameters.
- 563de48: Keep generated order positions compact when tools append or prepend long sequences of records.

  Speed up ordered record pages filtered by an indexed boolean.

- 6ba78c5: Keep incomplete devices from replacing a lost Cloud record stream and preserve their pending edits until a complete device restores it.
- cca9b29: Keep background task lifecycle notices out of conversations, preserve OpenCode question choices and replies, and wait for harness readiness before sending an answer.
- 3589860: Defer frontend compilation for unopened extensions after a restart so native pages can open while the runtime restores its watchers.
- 88d67ac: Remove a deleted project's folder config even when the project is deleted right after Prompt Studio starts.
- dc8855e: Keep restored local tools from running during discovery while they remain disabled.
- 3d9e59e: Finish workspace file maintenance and restart recovery before deleting its local directory.
- 86bbbef: Keep sessions and navigation within reach: refresh session pins without waiting for unrelated resources, open resource and collection pages by dragging, reopen closed tabs, and preview complete shortcuts in open menus. Add project-tab settings actions, compact Cloud status, fix retained Home reads and editor toolbars, and show nonempty linked-resource groups with relationships discoverable from either end. Expose session links through a right panel menu that follows attached and floating sessions and hides when empty; keep session navigation focused on conversations and keep the Side launcher floating above Main. Deliver streaming refresh events immediately and hide empty chat attachment trays.
- e4c6d26: Type `_` and `?` in the file editor without opening Keyboard shortcuts. Keyboard shortcuts now opens with Mod+/, and direct shortcuts can no longer use keys that type text.
- 69efa88: Recover stalled Cloud sources safely and show source phases and named file transfer activity.
- cd01ece: Keep system activity available in the status bar and simplify extension install, upgrade, and switch feedback.
- 2d1a60a: Show batch upgrade progress and inline extension results, and combine overlapping workspace refreshes.
- 52c0bc9: Keep canceled queued messages out of chat, keep tool calls visible after steering, and show desktop startup and recovery actions in empty states.
- b126b73: Keep incompatible extensions visible with compatibility diagnostics while healthy tools continue running.
- 1170295: Run all eight fixed performance workloads on Linux x64, Apple Silicon Mac and Windows x64, and reject incomplete evidence. Leave benchmark PRs for human review and merge.
- e43cf6a: Reuse accepted tools on warm starts and prepare extension updates in a shared background worker.

  Prepare independent extension installs with up to two shared workers while preserving source ownership and the total build-process limit.

- 428996f: Show workspace providers in the extension contribution inventory.
- 84b0ca6: Pass the session's approval channel to harnesses on a session's first turn, not only when it resumes. `HarnessStartInput.approvals` is now part of the start input; older hosts pass it only on resume, so treat it as optional.
- 013099f: Show each harness's own icon in every model selector again, including project defaults and parameter forms, and install extensions such as GitHub Copilot whose dependencies locate their own files through `__filename`.
- de66f90: Hide session workspace information when Workspaces is unavailable and refresh open conversations when tools change.
- 4c477e5: Keep open files stable when unrelated tools are prepared or sync supplies an unchanged extension configuration. Refresh only the changed tool's project and extension scope.

  Open a selected panel after its menu closes, so a new terminal receives keyboard focus without taking focus from an open menu.

- b961eed: Keep encrypted sync index nodes in files beside the database instead of in it, remove the ones no saved root needs, and reclaim the space on first start. Renaming extensions no longer stalls startup on large homes.
- 34f00bd: Fix Home appearing in two panels when returning from Canvas after its retained view expires.
- 1e22f30: Keep edits a device makes to items it moved itself when another device's move of the same collection wins. The edit is saved again on the item, so the winning move carries it. The in-memory test storage now forwards partly skipped saves as well.
- 4a8a70a: Keep the API responsive during repeated extension reads, reduce database work for batched resource links, and defer refreshing a board while opening a newly created row.
- c2e7a01: Keep keyboard menu selection when layout moves a previously hovered item away from a stationary pointer.
- 4e74580: Keep a newer installed extension when the host catalog or a concurrent upgrade selects an older version.
- 2c96b1d: Keep restored extensions inactive during automatic candidate and webview preparation until a project enables them.
- eb4d205: Keep stopped chat reading in place when visible content shrinks during a panel resize, and preserve automatic following across overlapping resize observations.
- 378559a: Keep Files selected when a workspace document opens and restore the file-path header's bottom border.
- 0b6fd0c: Reduce repeated collection count reads and Activity publication writes, and use bounded candidate reads for installed alternate page orderings.
- dc3d342: Keep completed chat rows and resolved attachments stable while replies stream.
- 78b8852: Show session and other tabless page titles in the breadcrumb only and display skill file paths in the file viewer.
- dc72ed7: Forward backend performance probes through the packaged server so startup captures record real responses.
- 0145c2a: Export a controlled DashboardRenderer from @pstdio/ui/dashboard-renderer with caller-owned metric, chart, and table data, responsive drag and resize editing, layout modes, and popover settings.
- 3fdbb57: Keep a project usable after switching away from it and back while a file editor is open. The editor is recreated instead of failing with "This project couldn't open".
- 335cfc2: Read Mac terminal foreground titles from native process metadata and observe plain-folder files without starting unnecessary Git discovery subprocesses.
- 74dfce8: Use an ordered access path for record pages without equality filters, including databases with existing index definitions.
- 7aa437f: Overlap independent installed extension discovery while preserving registration order and draining active reads before failure cleanup.
- 01bceb8: Open selected collaborative documents in one admission request and support indexed alternate orders and maintained group counts for paged views.
- aa85ef2: Prepare immutable extension revisions faster by copying snapshot files with bounded parallel I/O while retaining complete inputs and cleanup guards.
- c41a3ac: Keep a Canvas pan from activating its control again after keyboard activation during the drag.
- 0579164: Restore the Git worktree provider in existing projects and preserve independent saved text files when a first-party extension changes its ID.
- 41e5e87: Show Cloud only projects and outstanding deletion operations in the project picker. Offer separate confirmations for device cleanup and permanent Cloud deletion. The shared deletion dialog supports disabling confirmation until the user acknowledges a required option.
- cf78831: Keep project tabs usable after a view fails, and offer recovery when the desktop workbench stops.
- ccae1c5: Observe workspace files, expose Git-ignore decorations, and retain expanded tree rows while selection refreshes, and let extension commands use the host delete confirmation.
- 9f04223: Keep broad filtered record counts bounded by looking up each identity membership once.
- 30382c0: Speed up extension image previews and text reads by looking up individual artifact files directly.
- e468e24: Keep saved assets and drafts available after first-party extensions change names.
- f54b954: Allow the Side Panel to open before its extension content loads.
- a0fb3f5: Keep action errors local and dismissible, show system notices in the status bar, and represent workspace readiness in the conversation controls.
- e85a85b: Keep built-in collection views read-only in the view bar: saving edits to one creates a new view, and built-in tabs offer Duplicate instead of Rename and Delete.
- baa1675: Keep the local database from growing with edit history: reclaim space from rewritten rows while the app runs, and remove two tables that stored data nothing read. Automation run events now number each run's steps 1 to 3.
- 248923d: Discover installed tools across projects while folder watchers reconnect or another project's frontend refresh is pending.
- d624df9: Release old extension stylesheets from memory after caching their import paths.
- 7b50fe8: Release the idle overflow extension preparation worker while preserving stateful watches and restarting parallel preparation when needed. Reuse successful accepted extension loads across project discovery without retaining failed evaluations or hiding newly accepted revisions. Check Windows process liveness through its native process handle instead of undefined active-process exit-time output.
- db3dabd: Keep Cloud projects available in the account catalog after removing this device's downloaded copy. The host rechecks upload completion before removal, resumes interrupted cleanup, and restores the copy on explicit Download.
- 488b865: A page whose extension tab stops returning a label, such as a removed note kept open with its draft, keeps the title it last showed instead of an empty breadcrumb. Empty tab, indicator and menu labels fall back the same way.
- 2e36eb7: Keep typing responsive while a long chat reply streams by reusing link handlers for completed messages.
- 9f724be: Show live session status in the conversation breadcrumb.
- cc5813c: Restore styles in batched extension webviews, serve fonts on demand, and load KaTeX styles when an equation is rendered.
- 5374f1e: Keep Cloud synchronization busy until its retained subscriptions are admitted after access renewal and their catch-up work settles.
- a519383: Stop offering an upgrade for a built-in extension that a newer release has merged into another tool, such as Git Workspaces after it moved into Workspaces.
- aa85ef2: Reuse content-based import parsing across staged and installed extension copies while checking fresh source bytes and resolving each dependency graph independently.
- 3ecb827: Reuse maintained identity visibility when filtering and paging indexed records.
- bea93e2: Reduce repeated database reads when filtering resource views by breadcrumb.

  Queue a new record save in one database write while preserving reserved identities and idempotent retries.

  Write single-record projections directly while retaining the bounded bulk path for larger saves.

- e89584c: Reduce repeated row-layout styling while streamed replies update. Shared theme rules emit static row geometry and token spacing once rather than serializing them on every streaming measurement.
- 09149e7: Keep custom navigation groups in the Nav Panel or subnav where they were created.
- c795b8f: Retain readonly account, performance and preference queries across webview recreation, cancel optional read memberships independently, persist accepted preference choices in order, and support controlled diff selection and tree-row observation lifetimes.
- 9694ebd: Define live session icons once on resource references and refresh them across Workbench.
- 4aeb490: Show extension authors and project scope, with Enabled extensions grouped separately from Installed.
- 4b24eef: Add bounded collection pages, relationship selection, requested sort order, numeric summaries and canonical Markdown title query fields.
- f377f79: Links followed from a conversation in the Side Panel preview in Main, so the conversation stays visible.
- 26798fc: A tree in a page previewed in the Side Panel or Secondary panel, such as its Files menu, now reveals and selects that page's document instead of following the page open in Main. Its rows open in the same panel.
- 3539553: Hide empty system notices and use normal widget controls, simplify extension navigation, keep GitHub internal, install Terminal for Coding, and remove Activity from Notes.
- 5d0ac4d: Restore ticket board loading on large existing projects, reduce repeated extension discovery and database maintenance, and upgrade the registered extension when legacy installation folders coexist.
- aae2818: Offer a separate Skill Browser through Coding onboarding with automatic selection, extension groups, parameter-based Info, and native workbench header controls above Settings in the footer, and narrow the settings modal with properly spaced navigation groups.
- e56ea7b: Reuse unchanged memory storage projections while preserving independent values for every reader.
- 447cd2a: Sort installed and available extensions alphabetically in the extensions list.
- 21494ed: Keep note editors closed while their initial presentation is replaced
- a0adbef: Keep extension work bounded with collection-scoped indexes, indexed batch reads and conditional field saves, object-key selection, distinct related-resource pages, scoped workspace queries, and paged local and remote session history.
- 0eb8f3a: Paint the startup window before loading the workbench and avoid preparing Cloud keys twice per synchronization pass.
- 7308feb: Keep an open menu focused when a terminal finishes loading, so tab actions can complete.
- 4c477e5: Keep durable receipt writes from stalling when native directory paths use a different spelling.

  Keep agent listings connected while first-use tool preparation completes, so cold starts can report installed agents.

- 2e61d22: Keep the selected model at the top of model selector lists and show the harness icon in the selector button.
- 225fe6c: Match fixed resource group headings to tree sections and configure the default Notes opener.
- 3979b1a: Ask for tool approvals, such as running a shell command, in the same composer form as agent questions. Skip denies the request.
- ca1df69: Remove a project's folder recovery on Windows without failing with "resource busy or locked".
- a2e8cbb: Recover dropped page requests silently while retaining loaded content.

## 0.47.0

_2026-11-12_

### Minor Changes

- 9c44404: Expose accurate Cloud document progress and persistent sign-in recovery through the public SDK.
- 826dc74: Announce account status changes, including sign-in recovery, through `accountEvents.changed`, and include session history in Cloud sync progress.
- def61ff: Expose native Cloud sign-in progress and cancel replaced browser requests across all views.
- c4aaecb: Add Cloud status, account settings and device controls through the bundled Cloud extension.
- f917d92: Support resource-group context menus and content-sized page dialogs with shared headers and form actions.
- b1d2971: Run signed device actions and continue sessions across online Cloud devices.
- dec410f: Add message actions, SDK support, and a CLI command to fork conversations through a selected agent reply.
- 2f798b7: Let extensions offer a setup view for new projects and install catalog extensions for their project with `ctx.extensions`. New projects enable only the configured defaults.
- d9e7781: Preserve received collection edits and check which source may upgrade shared data.
- e92609e: Keep loaded tools and project state stable with scoped queries, shared editing and precise refresh lifetimes.
- 7516ff7: Let extensions display grouped resource lists with nested children and shared saved views.
- 29f08d1: Let extensions declare native conversations with immediate composers and scoped data, draft, and action bindings.
- 5c1e728: Provide the existing project Home page as a default project-local extension using public navigation, recently opened resources with session status, and setup recovery. Each project owns editable Home source under `.pstdio/extensions/pstdio-home/`; setup preserves its customizations.
- e68fb45: Let extensions use public dashboard commands for conversations, tools, setup recovery, and recently opened resources, with exact update-time conversation queries.
- 0edb970: Share declared Markdown sources live across devices with durable offline edits and transient cursors.
- 8184397: Load the requested Markdown editor while its document opens.
- 672868b: Deliver queued replies to an agent whose turn has ended while its background tasks keep running. Harnesses report these turns through the new optional `HarnessStartInput.turns` channel.
- 93298a9: Terminal panels keep running when their workbench closes, such as after closing a desktop project tab or reloading the page, and reopening the panel resumes the same shell with its recent output. Workbench terminal openers receive the panel's binding key, and disposing a workbench detaches sessions whose adapter implements `detach`.
- bc02ae4: Allow paged tables and boards to request up to 500 rows per page, expose `initialPageSize` for paged boards, and keep kanban columns and lists fully mounted below 50 entries.
- d7f4af9: Add device-local active workspace limits and expose live capacity through the SDK.
- 93298a9: Desktop project tabs keep each visited project loaded until its tab closes, so switching back shows the same pages, editors, unsaved edits, and extension views without reloading them.
- 1fbd110: Let installed workspace providers discover and validate project-specific choices before allocation and prepare owned local directories with scoped process execution before readiness.
- 403ed4c: Let installed extensions offer native terminal views with scoped workspace admission and presentation-owned PTY cleanup.
- f614716: Continue sessions on online devices with the normal composer, editable queue, approval responses, and target-owned workspace files and changes.
- 14e4de7: Add resumable API and CLI imports for exported session history, preserving dates, messages and attachments while skipping previous imports.
- be09ff4: Apply records in relay order with atomic conditional outcomes, explicit collaborative text and paged logs; settle local saves before first Cloud join.
- 184e167: Restore a cloud project's folder from another device's copy into a new folder, with verified no-replace publication, separate capture, download and restore progress, and `pst projects folder` commands.
- a44375d: Retain finite command query results across recreated webviews with scoped freshness, bounded retention and shared cancellation ownership.
- 7552937: Signing out of Cloud now ends sync on the device, and a device that returns after signing out or going offline never overrides changes made on devices that stayed in sync. Unsent saves stay bounded, large returns wait for review, and `account.projectSyncStatus` reports changes held or replaced, with `account.resolveReturnedChanges` to apply, discard or dismiss them. `pst projects returned-changes <project> [apply|discard|dismiss]` lists and resolves them from the command line. Breaking: devices on earlier releases cannot read saves from this release. Such a device stops receiving a project's changes at the first new save, retrying it on every sync, until it updates. Update every device of an account together.
- 3658216: Add inline sparkline and bar-chart table cells with saved row-height choices.
- 39796d3: Let extensions browse workspace files, rename workspaces, review changes, read device capacity and retain native file, tree and terminal interactions through scoped host services.
- 3535d18: Route Cloud live events and change notices through shared topic subscriptions, report remote reader state immediately, and support device calls with cancellation and immediate offline errors. Live protocol 2 requires both devices and relay to update; durable sync stays at protocol 1.
- ce1af65: Load tree sections and child collections automatically while scrolling through bounded cursor pages.
- 121c013: Let extensions present single-view pages in host modals with scoped resources and parameters while preserving the current page. Numeric controls can follow an enabling boolean control without losing their value.

### Patch Changes

- c82138a: Share project folder preparation between automatic opening and Retry.
- 0c751e4: Increase subtle border contrast slightly in Prompt Light and Prompt Dark themes.
- 61473a4: Support extension-owned SVG icons and searchable full IDs with a Tool Case fallback while preserving servicing sources for unlisted downloads.

  Keep keyboard toggles on the extension list, constrain long identities beside actions, and warn with a fallback for invalid optional SVG icons while bounding asset reads and publication at 256 KiB.

- be09ff4: Keep shared editor refreshes current when another unchanged view requests a save.
- d205fee: Keep tooltip positioning layers from blocking nearby controls.
- 0c55374: Reclaim database space after migrations, remove obsolete conversation sync documents, and show update progress during startup.
- 5f227d0: Restore dashboard pages, database migrations and upgrade exports in compiled app builds with the recovery worker.
- 27a6ac4: Extension pages opened by URL appear as soon as their project's tools are registered, without waiting for a second catalog read.
- be2c584: Follow other devices' sessions live with durable message logs and steady Cloud sync memory.
- 81c1ff4: Allow Retry to restart stalled Cloud project downloads.
- 8184397: Persist completed layouts once per transition while retaining every project scope.
- 8184397: Preserve appearance data and avoid redundant Cloud sync and panel work during project changes.
- f4f370e: Cancel and settle failed desktop startup preparation before opening a recovered workbench.
- 8182d53: Backing up a project folder to Cloud no longer slows the app: the folder is walked, hashed and encrypted in a background thread.
- fa16083: Cloud sync waits through a brief 502, 503 or 504 from the hosted service instead of restarting the download, so large projects finish their first download.
- efb7ac9: Keep React query observers safe when their authority retires before subscription.
- 275c256: Capture a folder at once when it becomes a project's folder, so a restored folder is uploaded as this device's own copy without waiting for the 30-second rescan gap.
- a078cf4: Start Cloud sync on a new device without waiting for every extension view to finish building.
- ee368ab: Open workspace files, linked workspaces and workspace creation through the bundled Workspaces provider while preserving contextual ticket navigation and existing host links.
- 9781fda: Preserve pending legacy deletions when upgrading a project with a large save backlog.
- 8184397: Coalesce Cloud status notifications and reuse unchanged owner observations so status reporting does not repeatedly compete with reconnect catch-up. Storage commits and transport progress immediately invalidate the affected owner.
- 59777be: Avoid a redundant Cloud recovery sweep when a full download already owns document discovery.
- f899484: Keep native-document observations on the shared event connection and handle native cancellation safely so retained resources cannot block project tools.
- 5c3b786: Allow extension commands to copy text results in the dashboard while preserving the browser's user gesture.
- 8184397: Prepare desktop dashboard assets during runtime startup without bypassing sign-in.
- 8184397: Load collection renderers and the terminal engine when their views open.
- fd503b0: Keep extension update availability accurate when optional and bundled extensions use different release commits.
- 28358cd: Deleting a project uninstalls the extensions found in its folder, and extension refreshes no longer stall the app as more extensions are installed.
- ab0c25b: Reduce repeated metadata work when publishing private session history.
- 8184397: Keep desktop startup responsive while securing performance recordings asynchronously.
- f637ef0: Align extension controls, hide identifiers while keeping versions, add automation switches in shared popovers, and omit empty settings sections.
- 3d76d3a: Read unchanged artifact files without reconciling unrelated files while preserving mount boundaries and remote updates; wait for Canvas watcher shutdown before releasing project files.
- 78ad967: Keep recovery source operations exclusive during concurrent stale-lock takeover.
- 33e54fd: Resolve linked resources through their owners in batches and keep card badge activation separate from ticket gestures.
- 69a70df: Use public text sessions for legacy Markdown and retain correct editor presence across delayed lifecycle replies. Retain native and installed recovery views through resource removal and allow explicit closure after the person has recovered their text.

  Stop cancelled Cloud transports locally while draining their admitted synchronization work.

  Preserve each retained Markdown view’s scroll and private recovery while releasing its previous public session before a successor opens.

- 34a56a5: Preserve the underlying connection failure when a large chat update is interrupted, without replacing newer errors or losing conversation history.
- adfdf60: Allow page scrolling through inline alerts and at the end of long alert messages.
- be79dba: Create notes immediately from the command palette and respect bound palette arguments.
- 70f26ed: Open and leave Sessions faster: tree rows whose data did not change no longer render again while the sidenav loads, and each row starts its context menu only when you first open it.
- 6df39fc: Open Tickets and other kanban pages faster: returning to an unchanged board no longer re-renders every card, and an open command palette updates when extension results change.
- 751dfb5: Preserve conversation following intent through virtual row measurements and hidden panels.
- 094a099: Keep nested navigation's back button in a separate fixed group above the scrolling content.
- 149ddeb: Remove replaced grouped synchronization and relay recovery code while preserving CRDT storage and public storage adapters.
- 691b9ed: Bound tool results to 256 KiB and coalesce pending chat updates while preserving history recovery.
- d02b393: Pin React and React DOM dependencies and peer dependencies to exactly 19.2.4.
- 9e87db1: Focus new composers after their selecting menu restores focus.
- 8cf242e: Focus new-session chat inputs, show session skeletons during mount, narrow chat content, match user messages to workspace rounding, improve workspace and command-menu controls, and prevent sent-message entrance animations from replaying.
- 26e2df1: Keep file actions bound to the selected document while tree data refreshes.
- b118f4b: Keep workbench interactions responsive as saved preferences grow.
- 96415ed: Install the Sessions provider by default and use its public navigation refs, preserving legacy URLs and saved panels through the same native renderer.
- 395cc0b: Keep Cloud document sync connected when extension views finish building.
- c921b20: Keep Cloud sync quiet while unread sessions stream, and sync session index changes through device logs.
- d0701b9: Report unsupported folder recovery with an actionable platform error while preserving existing data.
- 8184397: Speed up native storage hashing while preserving canonical SHA-256 identities across runtimes.
- 93d1e74: Declare extension IDs and official harness SVG logos with Gallery Thumbnails for UI Canvas, optional Agent Reports, Themes, and unlisted Remote Workspaces.
- f892128: Standardize themed charts on TanStack Charts with Carbon-based palettes and add a shared dependency Gantt chart.
- af0b535: Keep keyboard activation and subsequent pointer controls working after panning a Canvas preview.
- 0b9d542: Add a reusable keyframe timeline with grouped property tracks, full-height playhead scrubbing, frame snapping, context-menu keyframe actions, keyboard timing edits, a loop playback toggle, loop ranges, ruler pinch zoom and read-only marker review.
- 9f47beb: Keep document errors and recovery notices in a sticky footer without moving the editor's first line.
- c77c07a: Keep the Markdown editor in a lazy chunk so ticket content loads independently and failed editor downloads can recover.
- c3a5eb3: Keep status details loaded after closing so they reopen without restarting their views.
- bba1008: Repair missing cloud records from retained device copies when a latest state omits acknowledged edits.
- 8184397: Release webview bridge connections when their browsing contexts are removed.
- 630f667: Keep navigation responsive while text editors are open by sharing their live connection.
- 14e4de7: Allow forking through an earlier agent reply while later work continues in the source conversation.
- 3bfc96b: Keep extension testbench resource queries in the preview's project so linked-resource ticket rows load correctly.
- 8fe92d5: Download Cloud data during new-device tool setup while keeping offline readiness fenced until setup completes.
- 63e3a12: Refresh artifact views when the folder watch limit is reached.
- 8de4621: Show desktop recovery promptly after a runtime crash.
- b3ad06a: Keep project files in project navigation and show workspace sessions in workspace sub-navigation.
- 9f1605d: Close menus and popovers when their trigger is clicked again, including Auto Build activity, tab context menus, and controls with custom IDs.
- ea8ca3f: Clarify command palette names and groups, fill missing icons, and show assigned shortcut sequences.

  Raise the compiled core binary limit to 280 MB.

- d55065f: Keep the navigation header inside Main and preserve embedded views when panels change sides.
- 29f08d1: Keep failed message forks beside their Fork control without duplicating the error as a conversation Retry footer.
- 29f08d1: Preserve native chat queue settings, session forks, optional working folders, remote device controls, authentication channels, workspace links and durable legacy draft transfer for independently installed Sessions views. Keep dependent command pickers open, focused and keyboard-accessible while their options refresh, and apply command destination-page hints only to their captured Main viewer. Preserve live, virtualized resource-argument search with accessible status and captured command context. Send large native chat events as bounded stream frames and publish them atomically without interrupting visible history or newer local work. Recover unacknowledged native drafts after immediate reload and preserve newer work across owner replacement.

  Expose the existing pure session message patch reducer through the SDK so backend native-chat providers can omit UI runtime dependencies, preserving the UI export and prompt animation identity.

- 29f08d1: Restore compact native chat model and inline parameter controls using shared UI components, retain empty conversation guidance, and suppress unavailable-harness feedback while draft selection is still initializing.
- 69a70df: Refresh note and file metadata after native text edits by delivering their extension change events.
- 29f08d1: Keep resolved native session controls when typing starts before draft hydration finishes.
- 29f08d1: Keep accepted native chat input in prompt history while its queue receipt awaits canonical delivery.
- 29f08d1: Add an optional native chat workspace hub binding for existing workspace/device selection, setup status and diff information. Reuse compact workspace menus, retain existing-session-only opening and keep global workspace creation separate. Resolve harness selection icons from their exact installed extension source and make attachment upload an accessible Paperclip action. Use messages-circle for Sessions extension/collection identity and message-circle for individual sessions and the bubble.

  Keep native authentication setup exclusive with empty content while preserving history and quiet discovery. Retain message-level fork explanations for unsupported local harnesses.

- 3b6d139: Serialize import checkpoint polling with atomic progress updates.
- 29f08d1: Allow navigation trees to explicitly wait for an absent external owner extension.
- 8de4621: Dismiss closed dialogs after their exit animations finish, including when WebKit misses an animation event.
- 52b26bd: Keep chosen menu and navigation focus when a waiting composer becomes editable.
- 08ef437: Include the SDK runtime dependency in production API installs so the Docker image can start with native terminals enabled.
- afd5581: Organize the Canvas catalog by purpose and consolidate navigable examples into fewer frames; make in-frame navigation the default for Canvas authoring.
- 8184397: Load each workspace diff once in bounded parallel batches when opening extension navigation trees.
- 619dd42: Keep project files from opening a session preview and refresh the timeline immediately when returning after ticket creation.
- 1e3a060: Review motion studies and shader versions in UI Canvas, with parameters and explicit version saving in a right-hand editor and the selected animation’s timeline and transport in a bottom tray.

  Show the selected animated frame’s timeline and transport in a contextual bottom tray, using the shared UI keyframe timeline. Keep parameter and version editing in the right menu.

- f26039d: Restore focused title editing, reliable retained notes, bounded presence avatars, Cloud connection and preparation feedback, pending conversations, and native menus that preserve drafts across floating and attached presentation.
- 7aeeddf: Reject unavailable workspace providers before saving new workspaces, and allow explicit forgetting of orphaned remote workspace records without deleting remote resources.
- 66a040e: Keep text observation failures through delayed delivery. Upgrade @pstdio/sdk and pstdio together because shared text subscriptions require the matching server.
- 130625f: Increase Markdown H3 line height to match the other headings.
- 8184397: Resolve each shortcut profile from one settings snapshot and share unchanged iframe shortcut profiles.
- 868cbd7: Keep extension tools available without reloading their catalog after read-only commands. Catalog changes still refresh through their declared events.

  Show desktop recovery promptly when the window is not focused.

  Preserve resource shorthands during navigation so retained ticket trees reuse their reads.

- 2f798b7: Keep project setup overlays transient across reloads and open them only after an enabled setup contribution is known.
- 928d2c3: Cloud copies a project folder only when it has a `.pstignore` file at its root. Project data already syncs as records, so folders without one are no longer uploaded a second time, and Prompt Studio no longer creates a starter `.pstignore`.
- 71d93da: Keep following new chat messages when a panel resizes, while preserving deliberate scrolling through earlier messages.
- 6f5315d: Open notes without reloading the project sidebar on each selection, while preserving resource-dependent document navigation updates. Show a document skeleton while notes and ticket documents load.

  Keep the live note editor open when its title changes, without re-reading the document.

- bb38760: Expand and collapse pages with children, such as Notes, from their own chevron without reopening the page.
- 80180e9: Keep page parameters and other host props current when they change during asynchronous extension view initialization.
- be2c584: Show which device runs a session beside its workspace, and show another device's queued messages read-only while you follow its session. `ChatPanel` gains `readOnlyQueue` to show the queue above `composerFallback`.
- f614716: Keep read-only queues readable without mutation controls while their conversation composer remains available.
- 3a90f7d: Cloud folder copies never include `.pstdio/extension-storage`, because that data already syncs through project records.
- 4157ced: Keep shared Markdown typing responsive by batching background publication, distinguishing unchanged receipts from incoming edits, reusing source analysis, preserving input-owned undo groups, and avoiding unchanged workbench refreshes and inactive link-editor work.
- 1b30b87: Remember the last selected model and run parameters for each harness when switching harnesses in a project.
- 9043ae7: Continue a session on another online device without clicking Refresh queue after a brief relay reconnect.
- e03b165: Reconnect ticket text editing when its viewer reopens after navigation.
- 248be6a: Honor declared group icons in resource lists, including the device monitor icon.
- 9924e18: Restore optional project onboarding so each new project can choose its agents and tools.
- 0903b2b: Keep projects responsive while upgrading large legacy save backlogs, and resume conversion after a restart.
- 121c013: Keep retained tool visibility in sync when navigating between pages.
- 8184397: Reuse page ordering during navigation while preserving independent page lists and registration updates.

  Avoid recursively serializing unrelated shortcut arguments while resolving direct command hints.

  Update shortcut hint components only when the displayed hint changes, while observing current command availability and shortcut preferences.

  Skip numbered tab geometry and geometry-driven hint updates while shortcut mode and preview are hidden.

- 96415ed: Keep forking beside individual messages rather than in the session dropdown, and allow the generic Side-panel bubble to open without the Sessions provider.

  Preserve Main command-palette session status colors and offer local message forks without preemptive harness capability gating; drafts and remote sessions do not expose fork.

  Apply installed navigation trees' default node expansion using provider-scoped IDs, while preserving later user collapse choices.

- 3c56ac3: Open sessions without React render-time update errors from the Extensions resource labels.
- cd4d565: Keep concurrent shared-editor refreshes responsive when content is unchanged.
- 39796d3: Expose reusable command form fields and dynamic options through the public UI package so extensions can render provider forms without depending on Workbench. Preserve Workbench's contextual defaults and field renderer API. Keep the selected panel open when a webview updates its page parameters. Preserve the acted-on resource's owner during shared mutation confirmation, and reveal new inline inputs in long trees.

  Keep sidebar drag targets inside their visible scroll viewport so virtualized rows cannot intercept moves into an empty header or footer.

  Load complete lazy folder contents after optimistic moves and retain expanded branches when a provider snapshot refreshes.

  Keep queued tree move previews on one provider snapshot, and report completion of startup extension registration.

- 91b6eed: Coordinate shared extension source replacement across processes and preserve disabled providers when retrying project setup.
- 69f12cb: Keep project file search responsive by skipping installed dependency trees during recursive searches.
- 7412f68: Keep parent navigation items selected while their child pages are open.
- 5f46a0d: Delete workspaces without stalling Prompt Studio: workspace deletes no longer reload every project's extensions, and reloading unchanged extension storage indexes no longer re-analyzes the shared records table.
- c57865f: Keep failed native command input in the composer after unchanged draft updates.
- 5022989: Keep document saving silent, ticket properties compact, and long dropdown values contained; hide empty review links.
- 8184397: Avoid publishing unchanged extension contributions twice during project switching.
- 706ab86: Keep Cloud and performance monitoring optional, install Workspaces through Coding setup, show Home and Onboarding as preinstalled, and remove duplicate Cloud status and settings headings.
- c3a5eb3: Prepare status details before the first click, preserve their state, and pause hidden views through shared presentation visibility.
- 73f1060: Reduce redundant record revision work in large local saves.
- 6e9fa27: Paged tables and boards keep loading the next page when the data changed after the previous page, for example through sync, instead of showing "Query revision is stale".
- 5362fb8: Keep performance monitoring running across project switches and preserve the device's saved monitoring choice.
- 8184397: Drain direct session startup and resume work before closing the database.
- 1805dcf: Prepare bounded encrypted folder-capture storage and inclusion policy for recovery.
- f4a6a39: Expose optional connected-device identity on text participants while preserving each editor cursor's ID.
- de140a3: Preserve locally accepted legacy collection edits across independent offline changes while protecting record lifetimes.
- 8184397: Preserve terminal focus choices while loading the terminal engine on demand.
- 76df8c9: Project synchronized note edits to their local files even when no editor has opened them on this device.
- 230a472: Show the selection actions toolbar when rows are selected in data tables that are not paged.
- 3116677: Restore error alerts with copy and retry controls in native conversations.
- 4224569: Keep repeated record saves fast as edit histories grow while preserving offline merges and transaction rollback.
- fd35161: Open Extensions between Help and Settings with Tool Case, fixed page headers and detail tabs, and nested extension detail navigation.
- a2ee01c: Respect header and footer placement across navigation levels and align extension list status tags with location last.
- 8184397: Reduce repeated theme initialization and overlap independent Git diff reads.
- c7a8149: Unify settings layouts, keep save and reset actions in the header, and protect unsaved settings when navigating or closing. Align Planner status and tag editors, group workflow and automation settings, and show visible loading skeletons.
- 204885f: Keep saved harness credentials private to the current user.
- 671e777: Provide a shared icon and title header for popovers and use it for System errors.
- 8184397: Keep Markdown editor dependencies out of workbench startup until a document opens.
- 4ea5dff: Drain cancelled Windows credential probes before removing their files.
- 3bfc96b: Show ticket-linked workspaces, artifacts, and other resources in one badge list with owner navigation and unavailable states.
- 7a0f314: Resolve Lucide's `user-round-key` icon through the shared UI icon resolver by updating `lucide-react` to the version that includes it.
- 93298a9: Reopening Prompt Studio reuses unchanged extension bundles, and a webview with a missing entry file reports its own build failure instead of breaking every tool in its project.
- f7289ac: Recover overflowing conversation observations automatically without showing internal errors or losing history and drafts.
- faf6279: Avoid probing Git when an installed extension already matches its pinned release commit.
- 8184397: Avoid starting unopened status views and redundant relay reads during project recovery.

## 0.46.0

_2026-10-31_

### Minor Changes

- 187bede: Restore a cloud project, or one extension in it, to a recovery point from the last hour, 12 hours or day with `pst projects restore`.
- 4f3928b: Store each extension record in its own document so saves stay fast and memory stays bounded in large projects.
- 65d36f4: Control Cloud early access per account and expose relay feature grants in account status.
- 17e518d: Get your cloud projects back on a new or reset device after signing in, and give a project its folder later by cloning its git remote or choosing a checkout.
- c157b26: Run cloud automations only on their assigned device and record missed occurrences without catch-up.
- 1d59445: Show closable tabs, page-scoped headers, compact tab cards with explicit creation actions, freely movable and pinnable tabs, and collection tab restoration across navigation.
- f5cbfe6: Add an optional Pi coding agent harness with native session history and streaming tool results.
- c938135: Add deterministic initial order positions for storage migrations.
- 3cac00c: Preserve startup performance evidence and export saved recordings for benchmarks.
- 856afcf: Keep retained workbenches isolated while switching between projects.
- 85a84ff: Keep pages and reusable viewers independent, derive headers from page presentation, and preserve navigation and focus.
- 1a7f935: Add a shared dotted Canvas viewport with floating zoom controls, configurable scale limits, and shared navigation gestures.
- 7116e1b: Let collection badges open panels and other navigation actions.
- 85a84ff: Support independent resource viewers in tabbed collections and safe replacement from resource-free landing pages.
- 34f8998: Expose device-owned performance captures, recording exports, and Developer settings controls.
- dd5f406: Add optional bounded table and board queries with indexed page navigation and aggregate counts.
- 2ff78f4: Add shared keyboard actions and contextual targets across core extensions and repository tools, with G R for Scribble navigation.
- 714def5: Expose native harness account status and /login and /logout commands, with session setup states for missing harnesses and required sign-in.
- e3b8456: Move the performance meter and its details to the Prompt Studio Performance Monitoring extension, measure while that extension is loaded, remove the connection status badge, and keep status widget popover headers fixed with the scrollbar at the edge.
- 9931aa2: Breaking: 0.46 starts with a new database; data from older releases is exported as JSON to `~/.pstdio/backups/pre-0.46-*` for agents to re-import, and `ctx.storage.readLegacy` now always returns undefined.
- def084b: Add indexed record pages, aggregates and batch reads without hydrating owner documents, with safe runtime index activation and recovery of stale record and resource projections.
- ec820b7: Use hosted Cloud login by default while preserving self-hosted account service overrides.
- 37383ef: Sync extension records between devices again: each save travels as one encrypted update in a per-extension record stream.
- c37aad4: Version core extensions independently, store extension data under full `<publisher>.<name>` IDs where each extension starts fresh, and add opt-in PSX registry installs.
- add1413: Add reusable outliner previews, persistent controls, multiselection, and keyboard reordering.
- bf6b2d1: Add JSON session lists and restore harness control hover feedback with explanatory tooltips.
- 85a84ff: Preserve each viewer's navigation context and prevent stale actions from crossing project or deletion boundaries.
- 4212050: Add shared keyboard actions, global panel/fullscreen toggles, Ctrl+Tab and numbered tab selection, automatic exit after completed actions, and a grouped palette reference with one default shortcut per action.
- 961fa89: Refuse extension storage records over 256 KiB and commits over 4 MiB, and export `storageLimits` and `isStorageLimitError`; this moves the extension API to 0.3.0, so store large content as files.
- 9f0140e: Add explicit CLI live steering with guarded delivery and no automatic queue fallback.
- 35226d1: Let extension status items open detail views in a host popover.
- d91e4da: Sync cloud project extension sets with encrypted packages, atomic activation, and version-gated data writes.
- 1a7f935: Add a dependency timeline through its own package entry with shared Canvas navigation.
- 85a84ff: Support page-owned Main content, non-rendering page groups, and independent panel views with mode-owned fullscreen policy.

### Patch Changes

- 0c1d165: Avoid constructing Chakra's unused default theme system during UI startup and require Chakra 3.21 or newer for its theme entry point.
- b86f345: Add Home above Sessions, keep project navigation stable when entering and leaving tickets, place the mode return first in subnavigation content, and remove the desktop project breadcrumb button.
- e9ddc6b: Restore graceful Ctrl+C interruption for extension smoke commands in Windows terminals.
- 3ae8c53: Bundle catalog extension sources, guard optional system Git features, and cap core binaries at 200 MB.
- 8271995: Prepare local folders and restore synced files when opening cloud projects on a new machine.
- 2f9afd0: Keep themes steady across projects, share theme conversion, and add Prompt Contrast Light and Dark.
- 969d652: Give user chat messages a background that stands apart from the app background in imported VS Code themes such as Monokai and Dracula.
- d5b11df: Answer unfiltered record totals from a stored count so large views with many deleted records open quickly.
- cbafa28: Keep a closed collection landing tab, such as the Artifacts library, closed after reload.
- 63f0303: Publish `@pstdio/canvas` with a `pstdio-canvas` command that builds and watches a project's `.canvas.tsx` files for UI Canvas.
- 8e004ed: Breaking for `@pstdio/canvas`: decorators now receive the frame's theme as `{ id, mode, tokens? }` instead of a string, `setup` is removed, `CanvasVariant` and `CanvasProject` are renamed to `CanvasFrame` and `CanvasPreview`; builds also support Vite `?raw` and `?url` imports, keep state for common controls, record each frame's `defaultTheme`, and rebuild when `tsconfig.json` files or the builder change.
- 22ccce1: Show live steering messages immediately and restore rejected requests without unconfirmed delivery notices.
- 8db3deb: Publish project identity and name together when selecting or clearing a project.
- af71240: Start the database faster from a prebuilt locale-aware engine and drain session hooks before shutdown.
- 4a7e459: Allow cards to move between every board column and remove drag permission settings.
- f4f5498: Allow searchable menus to portal inside their owning dialog for accessible search and selection.
- a5aaf39: Expose full project session controls, conversation streaming, approvals, attachments, and native commands to extensions.
- b85d464: Open the Side Panel without an error when its bubble is clicked while a project is still loading, and offer mode panels only in their own mode.
- b5d3e2c: Replace Storybook preview tooling with native Canvas composition and critical Playwright checks; limit visual verification guidance to critical risks; distribute UI Canvas as an optional extension with a working-with-Canvas skill and dependency-scoped frame startup.
- d2d175f: Keep desktop startup waiting through long database work and show its progress.
- d2d73b8: Preserve live webviews and unsaved state when switching session previews.
- 422d8cb: Keep panel and fullscreen controls visible beside native window buttons on Linux and Windows.
- 3cac00c: Report accurate backend CPU usage on macOS.
- d07cb26: Move an older database aside on Windows after temporary file readers release their handles.
- d72e610: Recover relay uploads after a database connection failure.
- 64513fa: Record native performance collection on time and reduce desktop checksum allocation work.
- 371aa05: Reuse installed local default extensions when project setup follows startup.
- d8118ff: Exclude generated Canvas and test output from extension source archives.
- 2cd86db: Improve chat activity placement and Solarized contrast and tag colors.
- 8be4ead: Count large record frames and downloaded update tails toward relay compaction.
- 85a84ff: Keep split frames fixed, respect focus choices, and remove the hidden-header hotspot.
- 9931aa2: Save groups of large extension records without running out of database memory.
- f389891: Reduce repeated label resolution and row layout during workbench interactions, and start the desktop metrics helper without loading unrelated CLI commands.
- 107a58b: Accept semantic prerelease versions when packaging nightly core extensions.
- 3af6c31: Retain encrypted manifest descendants until their final relay reference retires.
- 2b48d68: Prepare default tools before concurrent projects become visible.
- cf4a55e: Complete interrupted default extension installs when creating a project.
- e68ddda: Open workspace files without diff computation, preload Monaco alongside file reads, save workspace edits explicitly, and keep compact file trees within their viewport.
- 96be793: Hide dot-prefixed folders by default in the project folder picker and toggle them with Cmd/Ctrl+Shift+Period.
- 85a84ff: Scope Main tabs and choices to their page, preserve viewer context and safe history replay, and resolve declared breadcrumb icons.
- 3c60fb2: Show the active Workspaces page and tooltips for navigation actions.
- fff7222: Restore page resources through history when a related preview closes and preserve legacy page headers.
- 077436b: Build the dashboard before embedding its assets in the CLI.
- 0c308d9: Reuse installed default extensions and preserve hidden collection page state while deferring rendering until the page is visible.
- ec3e14f: Keep card gestures owned by the nested control where the pointer press began.
- f874480: Hide command-controlled harness fields in run options and explain when to explore another implementation variant.
- fc61aec: Keep project switching and panel controls responsive, and preserve native performance sampling while a backend reply is pending.
- 1d15cbb: Load only each Canvas frame's compiled dependencies, cache immutable preview assets, and prioritize visible frame startup while preserving sandbox isolation and drafts.
- 141d765: Keep indexed extension record pages fast in large projects by giving the query planner statistics for declared indexes.
- e6cd77e: Keep published extensions consistent across devices when a leftover copy is disabled, a switch loses to a newer choice, or an uninstall fails.
- b393779: Hold Alt to preview keyboard shortcuts, select numbered tabs without entering shortcut mode, add G → H for Home, show Mod+P on Search, deprecate the Help shortcut layer, and stop looking up shortcuts while typing plain keys.
- ccb446b: Name extensions in the performance popover when the meter appeared before the project was selected.
- e9ddc6b: Reduce shortcut discovery, unrelated region renders, and panel menu updates during resizing.
- d363d4b: Close a deleted resource's tab when deleting it returns to its parent collection page.
- 2523fc7: Keep typing responsive while projects sync: storage changes reload only the changed project's views, once per burst of writes, and sync rounds that change nothing no longer reload views.
- f92b55d: Keep extension packaging local and report interrupted extension checks consistently.
- bf6b2d1: Use a 380 ms first-hover tooltip delay, show harness setting labels, reveal clipped tab titles, and keep full prompt history navigable while drafts are saved.
- 2b48d68: Keep extension metadata stable, relocate installed assets, preserve source sync errors while refreshing outside locks, and validate explicit workspace bases directly.
- 414e7b2: Give a Windows database home the same path whether it is opened through a short or a long folder name.
- 08d82a4: Publish SDK API metadata and support SDK/UI previews without a host release.
- 066cd94: Show the session in a Side Panel opened while a project is still loading, instead of an empty panel.
- ac61af8: Use recorded observation timestamps when checking settled performance memory.
- 27ef0a3: Negotiate relay support before uploading encrypted manifests with immutable child references.
- ac3423d: Keep resource numbers fast with per-record sync and preserve aliases after offline repairs.
- 3801ad9: Keep Cloud access renewal working when concurrent requests fill the database pool.
- 9ba0f5b: Keep extension package hashes stable across repeated packing.
- 2cd86db: Match content panel surfaces and keep elapsed activity in the workspace header.
- d9e588c: Validate replacement webviews together so source extensions refresh faster.
- 85a84ff: Scope static Main browsers to their page, offer resource viewers across pages, and preserve native navigation ownership and current resource breadcrumbs.
- 8729077: Keep host-required extensions enabled across projects and add app-wide panels with device settings.
- fff7222: Use tabless Home and Sessions pages with independent viewers, consistent session icons, and a non-clickable Sessions breadcrumb group.
- 5bcd317: Retain identical resolved theme catalogs when switching projects to avoid redundant theme renders.
- 9a5b1f4: Keep synced projects online when relay access renews on schedule, instead of briefly showing them offline every five minutes.
- c241f7d: Keep the workbench panels, navigation header and status bar mounted when switching projects; only the previous project's views are released.
- 597ee3b: Keep navigation group drags from activating panel dropzones.
- 35a2ab0: Focus a terminal opened from a menu even when the closing menu returns focus to its trigger.
- 300f514: Show Settings in the project picker, hide background controls, and reuse installed defaults when opening the first project without reloading.
- b988745: Show navigation section groups without icons.
- d54da21: Show a minimal, borderless Main header with view menu openers on tabless pages, and keep those menus with their page content.
- 0c308d9: Initialize fresh homes with one database engine and avoid unused performance-monitoring work.
- 36aa19a: Bound manifest downloads by their authenticated ciphertext length before buffering response bodies.
- ce95125: Close extension test hosts through runtime control before cleaning up.
- 216b519: Bound ticket descriptions and use shared scrollbars in create dialogs.
- 414e7b2: Start normally after a first start was stopped while it began preparing the database.
- f5c5c4b: Keep variable alerts bounded with full-message copying and matching scrollbars, and prevent offline icon lookups from crashing the runtime.
- ccefd1d: Render native view toolbar actions as xs buttons with a leading separator.

## 0.45.0

_2026-10-22_

### Minor Changes

- 9a6b0d2: Merge extension data locally with durable CRDT documents and history-independent saves.
- 57ac840: Let extensions read the Cloud account, devices and each project's sync status, and sign in, sign out or change which projects sync.
- c29a2bf: Release unused session resources after thirty minutes while preserving open tabs and active work.
- a4145c6: Read workspaces, sessions, and full transcripts from your other devices through encrypted private project data, and preserve updates while sync streams initialize.
- c1c9533: Log in once with Google to make a computer a device that syncs every cloud project, and manage devices with `pst devices`.
- 107c9e0: Add Windows drive selection to the folder picker and expose runtime drive discovery through the SDK.
- 9286f4a: Share harness controls and native resource actions with webviews and preserve popover keyboard focus.
- e7f8c90: Enforce independent mode panel permissions and share accessible panel controls across hosts.
- edc7b4b: Sync encrypted documents and blobs, upload latest states, and repair missing offline edits.
- da5f884: Add a two-device storage test helper with automatic merging and replaced-value reports.

### Patch Changes

- d63201a: Allow panel placement changes with valid move actions and clear insertion targets, and pin tabs dropped onto closed panels.
- 5a2fceb: Add the blind relay protocol and store for encrypted updates, latest states and blobs.
- 6e0c8b9: Keep local record and legacy reads bounded as retained journal history grows.
- 77fb351: Show each website's own icon on web links in chat.
- d15c674: Render sortable subnavigation lists by visible rows, show declared structure before loading contents, defer row menus and editor mounting, and return session launches before agent startup finishes while preserving requests for recovery.
- 9cea817: Align project tab drop indicators, drag bounds, and label sizing with shared tabs, and keep the add button beside them.
- 09a3062: Dismiss open menus and popovers when clicking the desktop title bar.
- f26fa35: Report that an extension is not in the catalog, instead of "Project not found", when `pst extensions add` names an unknown extension.
- 0069306: Let the relay and account manager run under a path of one address, such as `https://base.prompt.studio/accounts`.
- f70dd3f: Present Main fullscreen while preserving the global panel layout and live views.
- 1072010: Prepare independent default extensions concurrently during first-project setup.
- f601ef4: Encrypt synced project data on each device with keys from the account manager, and give future data a new key when a device is removed.
- aad171f: Resolve resource identifiers before running commands without a parameter form.
- aad171f: Keep keyboard focus in the performance popover when it opens.
- 217a38b: Keep toast close buttons and actions clickable over the desktop title bar in macOS fullscreen.
- db3783d: Show harness availability on Start and in sessions, surface harness issues through extension health indicators, preserve pending answers and confirmations, and keep outline action borders consistent.
- 63d2424: Update ticket properties immediately while changes save in the background.
- c112323: Prepare desktop browser login while the startup window loads to reduce warm relaunch time.
- aad171f: Show streamed conversations when opening them while content keeps arriving.
- 91a1da7: Add covered checkpoint contracts and isolated recovery conformance.
- 3d230ff: Fix theme selection from the command palette.
- bf68de5: Keep system errors in a scrollable status-bar widget with a count tag, keep action failures local, and align compact ghost alert controls with semantic interaction colors.
- 07028df: Keep desktop and browser panel controls together at the right edge and separate Windows and Ubuntu window controls.
- 2528225: Keep deleted resources closed and discard stale related-opening results.
- 080759b: Include the service telemetry workspace metadata in container builds.
- 1072010: Restore failed native command drafts when their acknowledgement arrives after failure.
- 8dc65bf: Speed up extension startup checks by reusing import scanners and unchanged source parses.
- 9a6b0d2: Open large Planner boards faster after a restart, show loading placeholders until views and field labels are ready, and keep visible navigation mounted during refreshes.
- b7a29c2: Share open-tab inventory without retaining replaced default pages, save only customized layouts, index idle deadlines, cache session lists by their source tables, and stop retrying rejected retention claims while cleaning up lost responses.
- 501fd58: Keep a synced project ready when another device's folders arrive in personal history.
- d10df43: Show chat file bubbles only for files and items that exist, keep text and formatting when copying a message, and open line links to tickets, notes and artifacts.
- 51d5449: Leave webview command failures for the caller to report, so each failure shows once.
- 1f3d64e: Let Planner and Reports migrate their own legacy templates with public storage helpers, and remove the template migration from core.
- b23436c: Group the desktop maximize button with the top-bar panel controls.
- c5a1641: Show active work in concise cards with icons and readable automation names in the scrollable desktop quit warning.
- 00d29f9: Keep offline resource numbers unique and preserve earlier numbers as aliases.
- e7f8c90: Restore web panel controls and fix extension sessions, required panels, status widget sizing, tab menu dismissal, and resource actions.
- 2e021e3: Share local document edits across extension views before saving finishes.
- dff61b6: Report each storage save's sync `state`, make `expectedRevision` optional on `records.commit`, and deprecate the storage conflict members.
- 1072010: Preserve retained views and menu focus, finish navigation rendering, prevent extension discovery from undoing uninstall, and wait for extension command exit on cancellation.
- c2807ac: Load tickets by ID without waiting for editor modules or reloading hidden boards.
- a2df0cb: Add shared compact prefixed IDs, stable migration IDs, and device-unique order positions.
- b838ba9: Render multiline parameter text at full width with its label above.
- 2f7efac: Bound concurrent workspace deletion and session writes, and fetch only the session summaries needed by Planner badges to reduce bulk archive CPU spikes.

## 0.44.0

_2026-10-18_

### Minor Changes

- 64aff9e: Move allocated files to publisher-isolated extension storage in extension API 0.2.
- e0d2a76: Add resource-owned related tabs with mode-scoped panels, remembered closures, temporary automatic reveal, pin-on-drop retention, and qualified activity-ordered session queries
- 6e404ed: Export the chat question form controls and state hook from `@pstdio/ui/chat-ui` so other views can ask questions with the same tabs and choices.
- 6655795: Add extension-owned data migration versions and scoped access to retained legacy records.
- e2b23f5: Add typed page params and persist extension-owned webview preferences on the server.
- 25c534b: Open related resources with a default-on Appearance setting, keep one leftmost preview per tray, and show preview replacement while dragging.
- 45580fe: Synchronize extension storage and declared artifact files transparently across enrolled environments.
- 39d5ddf: Add durable grouped storage with guarded saves, retained conflicts, and public SDK access.
- 26bb359: Add stable workbench bindings and isolate local runtime identities, connections, and caches.
- bc13b78: Add resumable verified asset storage with streaming uploads and retained immutable versions.
- 452aeb8: Allow reordering saved views in Kanban boards and data tables with drag and keyboard controls.
- 7572b09: Repair extension logging, lifecycle events, webview context, test helpers, and notification snoozing; remove APIs deprecated in 0.43.1 with replacements listed in the extension API 0.2.0 migration guide.

### Patch Changes

- 8b1511f: Fix long user message collapsing with a taller borderless preview, a smooth fade above the solid footer, and shared scrolling for expanded messages.
- 56e1228: Keep typed folder paths when directory loading finishes.
- 0abbc68: Record project setup and extension installation phases in runtime diagnostics.
- e1ce734: Keep the app responsive while copying, relocating and cleaning up extension updates.
- d6c34a7: Unify notification status changes across extension commands and HTTP clients.
- 2135a51: Add authenticated relay requests, streamed asset ranges, and revocable change subscriptions.
- 25b1747: Keep Monaco code and diff editors in sync with the app color mode.
- 191998c: Show command group help without the runtime, reject unknown subcommands, deliver complete piped output, accept `.` in `pst extensions add`, and name the target and versions in `pst extensions check`, which now says "this pst provides" for source checks.
- 191998c: `pst close` now returns once the runtime stops, even in a container whose init process never reaps it.
- afe5fe6: Add typed webview settings deletion to restore declared fallbacks.
- adc2df3: Create tabs directly in the chosen panel without disturbing other panels.
- 8fe8702: Preserve empty CLI option values so ticket blockers and other text fields can be cleared.
- cfcd7b9: Align menu labels and selection checkmarks while preserving hover and keyboard focus.
- 191998c: Stop the dashboard from opening a sync collection for the removed templates table.
- fe37abf: Translate localized extension parameter guidance in CLI help.
- 25c534b: Keep page context stable and restore tab menu focus.
- bcb38f8: Add linked count badges and restore document breadcrumb ancestry through owner resource resolution.
- a86ca88: Reuse completed session history and load active conversations from one authoritative stream.
- 49f752b: Keep table rows still while statistics load so clicks open the intended resource.
- c606207: Preserve resolved ancestry and validate replay cursors for shared storage.
- d9b060f: Record harness detection phases and distinguish deadline expiry from provider errors.
- a86ca88: Bound chat responses within long turns, keep user context sticky during scrolling, and avoid redundant rich message updates.
- d3a0941: Keep extension configuration, drafts, prototypes, tickets, reports, and backups in extension-storage.
- ea4a560: Share resource actions across navigation, tabs, and breadcrumbs and add a searchable session picker with live status indicators.
- 3e37198: Share camelCase session and workspace fields across commands and SDK clients.
- fb0c413: Show full tab titles on hover and keyboard focus.
- 31693f4: Deprecate filesystem hook contexts and the repository file guard while retaining pure helpers.
- a08ac05: Fix ticket column scroll height, align scrollbars with the column edge, and retain card content while dragging.
- 0abbc68: Wait for Windows process cleanup and report only surviving target process IDs.
- 3157d46: Let resource owners open claimed file paths and show resource bubbles in rich messages.
- e419d9d: Add virtual board rendering, complete move callbacks, and schema-only view refresh.
- eb26d78: Show correct database ownership recovery and allow Retry as soon as recovery is visible. Wait for the first workbench load before showing quit confirmation, and update shared resource inspectors during navigation.
- ec972ab: Recover desktop automatically once when its local backend exits, including backends started by the CLI.
- 191998c: Keep edited and user-owned files in agent skill folders: workspace sync now changes only files Prompt Studio wrote and nobody edited, `pst agents setup` and `install-skills` keep existing skill folders, and `pst agents install-skills --force` replaces them.
- 191998c: Installing an extension no longer restarts unchanged agent harnesses, so `pst agents list` keeps working while an install finishes.
- fc9a05f: Keep the storage passed to `makeCommandContext` so tests that patch it or pass a whole storage override reach the command again.
- fd40e73: Rename Planner to Project Planner and group ticket status and tag settings with a status icon.
- e0d2a76: Restore each mode's panels and moved tabs, keep Main tabs on their page and Side/Bottom tabs across pages, restore live tab behavior, and close unpinned tabs on page navigation.
- d5acfdd: Keep the right-click menu on list rows that also show a tooltip.
- a87809d: Deprecate historical workspace archive operations in favor of delete.
- 19c042b: Preserve complete command outcomes and share cancellable chunk streams across webviews, SDK and CLI.
- 83a7e7a: Use one webview host capability factory across dashboard, workbench, and testbench.
- 79073eb: Connect native storage to the relay and add a two-dashboard local setup.
- 191998c: Linking a resource whose kind no enabled extension declares now says so, instead of reporting an ambiguous owner.
- 0b86513: Add labeled resource menu sections and disabled action contracts.
- 6ed0c40: Preserve current webview build failures when Reload changes the source registration.
- fc1a846: Remove resting borders from tabs and chat composers while preserving the input focus highlight, align main and side chat insets, and match the workspace shell to the selected tab background without a header gap.
- 45580fe: Preserve paragraph heading formatting across saved and synchronized notes.
- a145162: Avoid fetching installed default extensions again during project setup.
- 1dc235f: Keep navigation visible without load-error notices in the nav panel.
- 759265f: Add paged session queries and cancellable SDK iteration.
- be6e8ed: Make resource link mutations atomic and consistent across extension APIs.
- ea4a560: Prevent stale placement refreshes from overwriting the active resource.
- 310e039: Fix Linux runtime descriptor leaks, OpenCode worker cleanup, and startup readiness.
- 4b3c6cb: Expose execution exit evidence and guard automatic session continuation against changed runs.
- 121db2c: Use typed dashboard requests and report the supported public SDK surface.
- 1ec80dd: Keep startup waiting with progress and a 20-second notice, wait for cleanup on Quit, and hide project search below eight projects.
- cf0dd46: Add typed webview clients, shared host context, structured errors and event-driven query refresh.
- 0325001: Add shared session rename, archive, and guarded deletion actions with synced navigation and public SDK support.
- f85d388: Share concurrent extension loads until their bundle build finishes.
- 9354c6a: Repair dependency readiness and workspace recovery, reduce Timeline startup work, and keep its controls visible with a skeleton while loading.
- 0ea0e49: Add paged resource queries and camelCase client contracts with 0.44 compatibility aliases.
- bee67a9: Align extra theme contrast and interaction colors, support application color roles in theme assets, and add a development-only component comparison Storybook.
- 83d67ff: Let extension tree rows show a tooltip anywhere on the row with the new `tooltip` field, such as a file's full path.
- 0a2adf3: Keep data table controls pinned while rows scroll and apply the selected theme to host terminals.
- 4b3c6cb: Place native extension controls in their Settings tab, save rapid edits in order, preserve status colors, and validate resource links against the enabled extension owner.
- 2ff0b7b: Define versioned synchronization contracts and reusable isolated protocol conformance cases.
- c02abd6: Keep Escape available to cancel project tab drags while tooltips are visible.
- e0d2a76: Keep shared resource tabs visible when moved into Main after leaving a resource page.

## 0.43.1

_2026-10-13_

### Patch Changes

- bf808e2: Keep running Codex turns alive when extensions refresh, a workspace is deleted, or an unchanged extension is reloaded.
- 18bc9e9: Use extra-thin shared scrollbars in view tabs, filter rows, and filter menus.
- 3bd11d0: Keep a queued follow-up visible after sending it, and stream every queue change to open chats.
- 3d58da9: First launch writes a smaller starter database, recovers on Retry if it stopped while unpacking it, and logs how long each startup step took.
- 265612a: Open new sessions in the Side Panel from its add button and chat bubble while a Sessions page is open.
- 44c59ca: Focus the chat composer when it unlocks after a send, autofocus, or queued request selection, without taking focus from another text field.
- ca8b132: Center chat content at a maximum width and keep the scrollbar at the pane edge.

## 0.43.0

_2026-10-12_

### Minor Changes

- 6001b76: Copy a link to the current page from the breadcrumb menu on every page.
- 0851ba5: Add paged session queries, shared filters, harness details and saved token totals.
- f0b78fc: Keep ticket drafts and attachments, remember the selected create action, align modal controls, preserve filter pickers, and keep settings Save controls visible.
- abff397: Add shared motion for tree reveals, panels, floating launchers, and newly streamed text with reduced motion support.
- 2c97ba5: Add a nightly update channel: choose Stable or Nightly in Settings → Developer tools or with `pst update-channel`, and the desktop app now checks for updates on launch and every four hours.
- 7ba285b: Load command-backed workspace choices in standalone and nested forms.
- 98b1708: Let extensions watch artifact mounts with `watch: true` and refresh views and hooks through `artifactChanged(mount)` when files change outside the mount API.
- c0a8d81: Add the `Attachments` harness capability, list harness capabilities in agent info, and hide the model menu for harnesses without models.

### Patch Changes

- ec9f15f: Advance the extension API to 0.1.3 for workflow status deprecations after the 0.1.2 release.
- 6e7b670: Keep running Codex turns alive when an extension edit or install re-provisions project workspaces.
- bb22a31: Show follow-up messages in the queue immediately while they are being sent.
- c46643f: Merge the Performance and Connection settings into one Developer tools entry under Workbench, next to Update channel.
- 50dc299: Add searchable nested Notes with uniquely named folders, immediate creation, first-save titles stored in Markdown front matter, persistent subtree dragging, tab actions, and deletion-safe refreshes, confirmed deletion and optimistic rename and removal, hide Workspaces by default, keep nested context menus beside their items, and reduce sidenav footer spacing.
- f1022ff: Pass hidden resource parameters to dependent command choices.
- d495d76: Remove the browser focus outline around scrollable panels.
- d10dabf: Keep sessions idle until their first prompt or attachment is submitted.
- a4c23ad: Add native research agent controls, channel pauses, and manual Social radar sessions.
- f0b78fc: Restore composer focus after delayed re-enabling.
- f099340: Simplify the artifact library with separated project brief and system diagram buttons, make library breadcrumbs clickable, move resource actions into the breadcrumb header, add version icons, and register searchable artifact resources.
- c46643f: Show the Machine tokens settings only after you turn on Machine tokens in Experimental → Beta features.
- 55e486d: Resolve extension dependencies through published exports in development and packaged runtimes.
- c4c3913: Add Planner timeline with shared filters and ticket forms, status and review icons, sticky track names, anchored menus, and one live extension view per frame.
- 6db7df4: Draw every row of virtual lists, such as trees, after their page is hidden and shown again, and on first mount.
- f822341: Wrap chat table cells by default and hide row numbers.
- c46643f: Keep the Secondary Panel closed when you add a terminal to the Main or Side panel.
- 775e88f: Open terminal hyperlinks printed by agent CLIs on Ctrl-click or Cmd-click, like plain URLs.
- bbeb2fc: Show tooltips next to triggers that set their own id, such as the chat question steps, instead of the top-left corner.
- c7e5a85: Hide file views for workspaces without local file access.
- 7e4e145: Build an extension's webviews once it loads after a failed load, such as after installing its dependencies, without restarting the runtime.
- 8bb636a: Build extension webviews in a fresh process so a view added by an extension update loads without a restart, and rebuild a webview whose bundle went missing.
- 357240c: Deprecate workflow status APIs in favor of extension-owned commands, settings panels, and query-owned enums.

## 0.42.0

_2026-10-10_

### Minor Changes

- 72a70c7: Add typed command streams with shared transport and cancellation for webviews, SDK clients, and the CLI.
- 184548f: Expose the shared collection view header and filters; let extensions manage project saved views.
- c42bf30: Add persisted Sidenav groups with inline names, drag-and-drop membership, rename/remove group actions, and anchored Help and nested Hide/show items menus.
- d8d669f: Install and validate extensions on the API host through one shared CLI, SDK, and dashboard route.
- 73ed54c: Add complete queued request editing with recovery after dispatch and notices that clear on draft edits, atomic combining, native steering contracts, and spaced delete icon buttons; hide unsupported send-now targets and isolate packaged migration extraction between hosts.
- 59dbcbb: Expose owner-handled resource drops with immediate previews and placement feedback, preserve identities and scopes within sortable navigation, and show selected panel resources and their actions in breadcrumbs, and support confirmed resource removals and optimistic renames across host UI surfaces, and retain loaded tab titles and actions during refresh.

### Patch Changes

- 510c87b: Keep optional markdown editors behind their lazy imports in kanban and parameter controls.
- 6fef4ca: Reduce repeated chat rendering and scrollbar style work during streaming.
- fc7db3a: Remove the automatic Related resources action from the shared header.
- c7713f3: Show assigned shortcuts under extension names, add main navigation and creation defaults with matching command palette hints, let idle navigation labels use the space released by hidden actions, and avoid unused schema snapshot extraction at startup.
- f486e8e: Show why a harness is unavailable, such as a missing or too-old agent CLI, in the harness menu, `pst agents list` and the agents API.
- cdf7e0a: Let React batch virtualized row measurements to prevent flushSync console errors when sending messages.
- 6fef4ca: Stop terminal input before shutdown closes the PTY pipe.
- 355984a: Respect harness process environments and Windows wrappers, validate CLI versions, and bound availability and model-listing version probes.
- 5d47dfb: Add shared resource linking controls with owner search, live updates, and unavailable destinations.
- 510c87b: Support full-screen palettes with optional search autofocus for mobile navigation.
- c7713f3: Show assigned extension shortcuts in the live keyboard shortcut reference.
- c2f0c1a: Fix shortcut key spacing and invert keys inside tooltips.
- c4a6794: Load extension smoke Playwright from the installed browser cache in compiled CLI builds.
- 8bcc4f9: Recognize npm-installed OpenCode and other agent commands on Windows.
- ad6d9bd: Give floating panel webviews a usable viewport.
- bf2bf8d: Keep the workbench fast while extension webviews stay open. Messages to a webview no longer leave a listener behind on the host window.

## 0.41.0

_2026-10-08_

### Minor Changes

- b94e9f1: Browsers sign in to the local runtime through a single-use link that `pst` opens, and a page load no longer hands out the runtime token.
- bd5df55: Boards and data tables, including built-in Workspaces, share search, a value-first filter picker with shared Value panels, full-width Apply filter buttons, persistent multiselect selection and footer actions, readable editable bubbles, compact icons and checkboxes, advanced AND/OR bubbles, boolean predicates, one sort in Display, and project-scoped saved views with layers-plus creation and grouped context actions; collections use one toolbar Filter action and show feedback when filters hide every item and no columns or group rows remain visible and data tables use pagination without a filtered-row summary; popovers stay anchored, use subtle borders, and avoid separator overflow; filter pickers are taller and constrain their height to the viewport, date editors use one exact-date Value field, scalar filter panels use full-width parameter fields and borderless text bubbles, view menus omit default actions, and columns can disable filtering, including Workspaces Diff.
- 576eb55: The desktop app remembers your theme between launches, opens its startup, recovery, and closing screens in that theme, and shows the warning about running work as a dialog over the workbench.
- 3d8fcbd: Expose native harness commands, slash completion, and provider-owned composer tags with status indicators and actions.
- 1fd5b6d: Add project-scoped resource links through the SDK, HTTP, and CLI with owner policies and legacy anchor migration.
- 2bf353b: Add opt-in performance monitoring under Settings → Developer tools. A frame-rate meter in the status bar opens a popover with the frame rate, the CPU of the workbench and of extension processes, and Pause for an extension that slows the app down. Agents read the same snapshot with `pst performance`.
- e47a873: Add movable workbench tabs, subtle panel drop feedback, grouped context actions, destination-aware Add, layout reset, and session rename while preserving live views and page ownership.
- 1ff0825: Open chat file references through canonical document routes with source positions and workspace file links.

### Patch Changes

- 8542b56: Confirm question answers after their tool results arrive, reject repeated or cancelled replies, and refuse answers with files instead of dropping the files.
- 3d8fcbd: Preserve message drafts while sequential questions and one-click plan decisions take over the composer.
- b2f4cfb: Give the macOS DMG window a Prompt Studio background with the app and Applications icons on each side of a drag arrow.
- ba05dcb: Add an optional connection status toggle with a green connected dot and a red Backend unavailable warning to Developer tools settings.
- 54f25c0: Keep the browser session out of cookies, so other servers on `127.0.0.1` never receive it and two runtimes in one browser keep separate sessions.
- 8542b56: Let Claude Code ask the person a question in the chat form and continue the same run with the answer or Skip.
- b94e9f1: Creating a project no longer fails when two workspace provisioning runs create the same new folder.
- 24916e8: Fix Codex async questions, clickable summaries with answers below long questions, and local image previews in chat.
- 092a063: Keep Sidenav order, placement, and visibility choices after the desktop app restarts.
- 7aaf64e: Refresh agent skill folders such as `.agents/skills` when you edit an installed extension's skills on disk, so new sessions read the current skill.
- 8d9a1f5: Extension installs no longer run package lifecycle scripts and install exactly what a shipped `bun.lock` names.
- c42c4d0: Keep the other extensions' pages, commands, and menus when one extension fails to register, and retry the failed extension on the next refresh.
- 657dab6: Sessions that extensions start now use the model options they pass in `harness.params`, on top of the project's harness defaults.
- b94e9f1: The runtime closes its database before a fatal exit, and extension watcher or session start cleanup errors no longer stop it.
- 13cd617: Fix webview tab drops and show single panel tabs beside menu openers.
- a2d2800: Deprecate workspace archive APIs in favor of deletion.
- 42d62b5: Delete unused ticket workspaces, mark tickets done on merge, and replace workspace archiving with deletion.
- ba05dcb: Show backend connection loss in the status bar, retain loaded navigation, and reconnect stalled sync streams.
- 0d022e1: Restrict extension Git transports, protect log files, avoid shell URL opening, and update runtime dependencies.
- 6f20714: Allow board panning and easier edge scrolling while dragging Kanban cards.
- 70fd7a3: Update KaTeX to 0.19 so equation rendering no longer reads render options from a polluted object prototype.
- 7b1d280: Move the Planner's implementation settings onto its extension page with a dropdown for the default target branch, list Ticket tags above Danger zone, and return `[{ branch }]` rows from `pst pstdio-planner implementation-targets`.
- ba05dcb: Add a ghost connection indicator and saved widget dragging and keyboard ordering in the status bar.
- 38ab7d1: Publish project default agent changes and every synced row a project delete removes, including sessions, workspace links and extension instances.
- 122103b: Open the project named in a page link, add an Appearance setting, list extension tools in search, show Workspaces in the sidenav, say that extension toggles apply to the current project, and show catalog sources at the running release.
- 8faa1c7: Preserve navigation rows and live views during resource changes while selecting the open workspace correctly.
- d20bd9a: Keep a selection field's label visible when its selected values are long; the value now truncates in its button.
- d1e047e: `pst` no longer starts a local API when `PSTDIO_API_URL` points at another machine that is down, and every CLI request uses the same default API address.
- 662cf1b: Remove unused runtime dependencies.
- 61bfc4f: Decide whether a ticket can start from its dependencies alone, and show why Run attempt cannot start a ticket in the dialog.
- 1dc789a: The API refuses to listen beyond loopback without a token, never sends wildcard CORS, and refuses foreign origins and non-loopback hosts when it has no token.
- c42c4d0: Keep each session's draft, attachments, and sent messages with that session when a Side Panel tab switches sessions, and keep the unsent draft after editing a queued follow-up.
- dd246f7: Stop the session queue from retrying work in a workspace whose archive or delete failed, cancel queued and running sessions when they or their workspace are archived or deleted, send `session.completed` for every finished session, keep the terminal title probe from blocking the API, and make `pst` fail on mistyped extension commands and missing or invalid option values.
- f130437: Point `pst sessions create --agent` help at `pst agents list` instead of a fixed list of agents.
- 8d68e16: Let string extension settings load their dropdown choices from a command with the new `options` field in extension API 0.1.2.
- 7691e04: Share one terminal session contract and one contribution id rule: the SDK exports `contributionRefId`, `commandRefId` and the renderer terminal types, and `@pstdio/ui`, `@pstdio/workbench` and the host use them instead of copies.
- 558ea66: Restore session navigation resource menus and keyboard menu activation.
- 4b23942: Show Sidenav rows as selected after users move them into the header or footer.
- 7aaf64e: Remove the manual skill "Update" action and the `outdated` and `outdated_agents` skill fields, because agent skill folders now follow the extension source automatically.
- bb62889: Report command failures once at the UI action that started them.
- 3d8fcbd: Hide attachments during question takeover and advance first radio answers while preserving keyboard focus.
- 0a558d6: Allow editing every board view while keeping at least one view per board.
- 446aba7: The Start page now says when project setup did not finish, such as when the default extensions could not be downloaded without Git or a network, and offers Retry setup.
- 2bf353b: Center status bar items in the space below the panels by removing the panel padding above the status bar.
- 2bf353b: Show status bar items that register after the status bar first renders.
- 4b23942: Show open panel toggles and other pressed controls as selected in color themes that set a background but no selection color.
- 7e0a388: Restore composer focus after submission when the parent finishes reenabling the editor.
- b64d71e: Clear the chat composer as soon as a message is sent.
- 51b102b: Show Codex clarification questions in the shared composer and deliver correlated answers or Skip to the live run.
- f130437: Add a `mono/S` text style for code in reading views.
- 8863793: Show an accessible tooltip on the project open / create button.
- b94e9f1: Extension webviews accept bridge messages only from the dashboard that hosts them.
- 9315d41: Reconnect extension webviews whose frame is reattached while the runtime page is still loading, instead of leaving them on a spinner.

## 0.40.0

_2026-10-02_

### Minor Changes

- ff2a1b5: Give harnesses a host question channel, so a session that is waiting for the person shows the waiting state instead of looking finished.
- d717a51: Add correlated question responses and optional live harness replies.

### Patch Changes

- 20353d8: Fix panel menus to reopen attached when space allows, float in panels 580 px wide or narrower, and size floating menus to their content.
- a35bf53: Keep each project's layout, including the Side Panel, across project switches, reloads, and desktop restarts.
- da3a21d: Let users leave a Sidenav level through a project crumb that returns to their last root-level page
- a7997c0: Let a person skip an agent's question, and offer free text as an "Other" choice so a single-choice question answers with one value.
- a297ebb: Remember selected harness parameters when reopening conversations and starting new sessions.
- 76c5326: Add scoped harness worker cleanup on extension reload, disablement, and host shutdown, through the new optional `HarnessProvider.dispose` callback in extension API 0.1.1.
- ec042b3: Keep the chat work timer anchored to the current agent run across navigation and reloads.

## 0.39.0

_2026-09-30_

### Minor Changes

- 266e1fd: Version the extension API with semver starting at 0.1.0, so extensions declaring a caret range such as `^0.1.0` keep loading across additive host releases.
- c223ff9: Add native view toolbar actions and command-backed parameter choices.
- c2992ff: Share saved board views and defaults across project clients and agents.
- 2177594: Open chats share one session stream connection, so they no longer use up the browser's connections and stall other views.
- 1135bca: Resource kinds can name a `resolve` command, so an open page shows the resource's current title, icon, and menus after its data changes.
- 5208194: Add Sidenav levels for pages, keep header rows and pinned rows visible inside levels, and give Notes and Sessions their own lists.

### Patch Changes

- 1160cde: Start faster by reusing unchanged extension webview bundles across restarts and checking them in the background.
- 8391ef1: Fix Markdown image insertion after fast keyboard selection.
- 6a29e3c: Show numbers of 100 and above in full in chat and Markdown numbered lists.
- 5208194: Scroll long right-click menus, such as Sidenav customization, inside the window.
- e367ed1: Tree and card menus check only the clicked resource's metadata, so they no longer pick up values from the open page.
- 365c0c4: Keep a session picked from a tab's menu in that tab, and reuse the tab already showing a resource after it switched in place.
- 5208194: Show where a dragged Sidenav row lands, including after the last row of a group or header, tint a group the row drops into, let rows be dragged out behind a group, and keep an emptied header or footer as a drop target.
- 2177594: Views keep loading until slow reads finish instead of failing with "The view took too long to load" after 30 seconds.
- cee29e1: Validate workspace provider params before creating environments.
- 2566264: Shrink crowded closable tabs before scrolling, keep other tabs at their content width, and keep panel tab dragging within its row.

## 0.38.0

_2026-09-29_

### Minor Changes

- 2c33616: Add a `workspace` command param that lets users pick a workspace type and its fields, such as the base branch, like in Create workspace.

### Patch Changes

- 5183e5f: Remove the Prompt Studio Planner Automation extension from the Marketplace.
- 788c117: Open new terminals in the project root instead of the app's working folder when no workspace is selected.
- 93785d5: Fix extension views that failed to load when another folder had an extension with the same name.

## 0.37.0

_2026-09-29_

### Minor Changes

- d0b80f6: Add declared clipboard writes and a shared CopyButton for extension drafts.
- 4c5c343: Add Upgrade all and per-row Upgrade buttons to extension settings, add a drop zone that copies an extension folder into .pstdio/extensions, show Reload with source-fix advice for local extensions, offer Copy error and Upgrade on load errors, and make Reload act on the requesting project's source and report the real validation error.
- 97a9d2e: Add signed Windows x64 desktop installers and automatic updates.
- 498fa1f: Require explicit navigation and resource removal on extension API alpha.14.

### Patch Changes

- 99c3471: A short conversation shows at once instead of blanking for a few frames, so a new session's first message no longer flickers.
- b9791ba: Chat problems appear in the conversation instead of banners, a message that cannot be sent stays in the conversation as "Not sent", and Retry is offered only for temporary failures. `@pstdio/ui` adds `AlertMessage` `onClose`, `ChatPanel` `conversationNotices`, and the `delivery: "unsent"` message state.
- 2025b9a: Sessions start again in projects whose folder was shared by several workspaces: each folder now belongs to one workspace, and upgrading removes the extra workspaces and any older project that shared its home folder with a newer one.
- c0dff06: Restore thinking-level menu selection for Codex, Claude Code, and OpenCode.
- 3985985: The project workspace settings no longer show a note under the folder path.
- 9ef96aa: Declare compatibility with explicit navigation and resource removal on extension API alpha.14.
- a6e7c99: Sessions no longer become read-only when saved and agent history disagree: history reconciles with the saved conversation winning, and the "Conversation cannot continue" banner, `SessionHistoryIssue`, and `onHistoryIssue` are removed.
- 4ec57a5: Keep shared navigation mounted during selection changes, support project-scoped extension navigation, and show settings entries as their data becomes available.
- c0dff06: Match thinking-level icons to planner priority colors and use a flame for Max.

## 0.36.1

_2026-09-28_

### Patch Changes

- e71834a: Create projects without fetching extension sources they never install, and install only runtime dependencies for installed extensions.

## 0.36.0

_2026-09-28_

### Minor Changes

- 8012028: Open one folder per project and resolve files and sessions through Git-optional workspace providers.

### Patch Changes

- dc5d073: Recover saved history that was cut short between repeated tool calls instead of reporting a conflict.
- 840fb97: Center the Settings dialog close button and show ungrouped extension navigation, such as Notes, in the top sidenav section.
- 86d807d: Bound view reads, propagate cancellation, and refresh only declared data dependencies while retaining loaded content.
- a189ad9: Use native recursive watching on macOS to observe new dependency directories without registration gaps.
- 03b1b50: Align the open project folder dialog with the latest design.
- eca8486: Describe repo-scoped extensions and project guidance in terms of the project folder instead of linked repositories.
- 86d807d: Drop a data table's old rows when a declared context value changes, keep tree sections the user collapsed, and load only the expanded folder's children.
- 1026dfd: Center close buttons in the project and notification search dialogs.
- 46276af: Keep single-resource Main views fixed without a redundant closeable tab.
- d4e1687: Remove the unavailable history banner and history review controls that cannot resolve conversation problems.
- eca8486: Show workspace lists with five default columns, hidden statistics, readable badges and dates, and breadcrumb icons that match each workspace.
- dc5d073: Preserve complete conversation history across reads, checkpoints, and resumes with guarded run ownership.

## 0.35.0

_2026-09-26_

### Minor Changes

- ab79d8d: Add atomic workspace and session resource anchor mutation APIs.
- 3964c0d: Add extension-owned durable automation runs and status events.
- ffe4aa8: Publish the desktop app for Intel Macs.
- 8bf80ba: Add workspace APIs and provider-based creation while preserving existing extension contracts during staged releases.

### Patch Changes

- 446835a: Persist saved kanban views across desktop restarts using host storage.
- 6d9346a: Restore Nx build cache hits and cache prebuilt Monaco assets.
- dccf04c: Load the Onest semibold font weight and draw keyboard key borders with the default border color.
- 4f52f42: Restore queued prompts and root workspaces, resolve default extensions at the host release, and report active workspace sessions and runtime work correctly.
- b893c60: Show provider icons and trailing selection checks, disable inactive choices, and reveal help from compact information icons.
- b044a02: Release all core packages under one shared version with combined release notes.
- 1019654: Build Monaco and its workers once and ship them with @pstdio/ui, so apps no longer bundle Monaco on every build.
- f585ab6: Build published type declarations with rolldown-plugin-dts, cutting type build time from about 38 seconds to under 5 seconds.
- 3433dad: Keep failed repository registration out of project state and reject invalid directory paths.
- d7c3128: Expose conversation recovery, scoped view events, and cancellable session and workspace reads.
- ffe4aa8: Fix native desktop runtime lifetime, extension loading and refresh, live table menus, and harness paths; defer diff and chart loading to speed up startup.
- 3c08334: Build with Vite 8 (Rolldown), which cuts a cold monorepo build to about 30 seconds.

## 0.34.0

_2026-09-25_

### Minor Changes

- a8f6354: Add handler navigation and resource lifecycle APIs while preserving existing extension behavior.
- 979a962: Add isolated extension smoke checks, browser setup through bundled Bun, and host diagnostics.

### Patch Changes

- abfc912: Breaking: import ResourceActivityFeed and its types from @pstdio/ui/rich-text instead of @pstdio/ui, next to the editor it renders with
- 817e5d7: Close the processes and terminals an extension invocation starts when that invocation ends, honour `timeoutMs`, and cap command output at 8 MiB
- 115222b: Show fresh document content on reopen and external refresh while preserving local edits.
- c6b0e1b: Show desktop update results for up-to-date checks, verified downloads, completed installations, and failures.
- f0da855: Resolve and watch scoped workspace dependencies on Windows and manage readable session attachments with their stored files.
- f0da855: Keep parent context keys when child extension contributions refresh.
- 1e6777b: Add repository-backed Markdown notes with independent titles, sidebar navigation, and a rename action.
- abfc912: Breaking: import ParamEditor, its inputs, and its types from @pstdio/ui/param-editor instead of @pstdio/ui, so the root entry no longer pulls the markdown editor
- fbb0c3e: Keep tree navigation ownership and selection aligned with active resources.
- f0da855: Keep scheduler deadlines active until shutdown resolves.
- 6e13c87: Keep overflowing chat tool call titles on a single line.
- f0da855: Fix Windows database lock races and clean up claims after failed acquisition.
- 5ed7348: Fix TSX file previews, keep editor popovers visible, and open terminal URLs with Ctrl-click or Cmd-click.

## 0.33.3

_2026-09-14_

### Patch Changes

- c27cf95: Preserve visited workbench views across page and mode navigation.

## 0.33.2

_2026-09-14_

### Patch Changes

- 7a4b8b6: Align Bun runtime and type definitions to 1.4.2 across development and builds.
- 500f117: Fix CI races and SSE shutdown errors, and speed up cold runtime, dashboard, and extension webview startup with Bun 1.4.2.
- a5d057c: Restore detection of shell-installed harnesses when the desktop app starts outside a terminal.

## 0.33.1

_2026-09-11_

### Patch Changes

- 8f62d88: Keep Git subprocess output pipes open until commands finish.

## 0.33.0

_2026-09-10_

### Minor Changes

- 7d7d794: Allocate extension resource identities and restore mutation events, queue recovery, and webview reuse.

### Patch Changes

- d1d8696: Show the desktop startup screen before loading remaining resources and starting runtime verification.
- d35577e: Preserve each project's last page when switching desktop tabs and allow drag and keyboard tab reordering.
- 7f73b0a: Update active and inactive session tab indicators from live session state.
- 8811178: Polish the macOS icon and title bar and connect desktop menus to workbench commands.
- 7f73b0a: Make notifications opt-in through Experimental → Beta features and update their entry points live.
- 6bd785c: Rebuild the project start page with a Prompt Studio panel, start actions, and recent project resources.
- 7f73b0a: Queue replies during active sessions and preserve failed drafts and accepted messages across refresh.
- 7f73b0a: Replace the originating tab when choosing New session or selecting an existing session from a draft.
- 7f73b0a: Remove automatic row menu chevrons while preserving menu access and explicit actions.
- cb232b1: Restore macOS project tab clicks by removing the inactive lifecycle title bar.

## 0.32.2

_2026-09-09_

### Patch Changes

- 07a641c: Keep the ticket context when opening workspace files, block sending a message without a model, merge harness run defaults into the default model setting, and return to the ticket body when the open ticket file is deleted.

## 0.32.1

_2026-09-09_

### Patch Changes

- 4f1e548: Add responsive split layouts and landing page recipes for downloads, tool examples, and building blocks
- 8418ab0: Render workbench panels as rounded cards with grip separators that show a bar on hover, and make the activity bar, header row, and status bar flat.
- e7b0c05: Expose dashboard URL helpers and project-scoped webview subscriptions with shared event ID resolution and reconnect invalidation, and fix desktop startup and webview module reloads.
- 54d1746: Move remote execution from examples into the remote-workspaces extension and connect workspace lifecycles and agent conversations to PocketCoder.
- 73ded1d: Add a theme-aware artifact gallery with persistent tabs, agent publishing, version history, rename, and delete.

## 0.32.0

_2026-09-08_

### Minor Changes

- 14692cc: Add persistent desktop project tabs beside native window controls.

### Patch Changes

- 62918f4: Fix desktop startup, Linux packaging, quit cancellation, detached extension process survival, and settings initialization.
- 94943a0: Improve contrast for muted light text and destructive button states to match Pencil.
- 62918f4: Add scoped extension checks, repair guidance, and package version diagnostics.
- 94943a0: Load code editor assets when an editor opens so workbench startup stays responsive.

## 0.31.0

_2026-09-07_

### Minor Changes

- 1d30451: Move artifact mount roots from `.pstdio/<package-name>/` to `.pstdio/extension-storage/<package-name>/` so extension package names can never collide with host-owned `.pstdio/` entries such as docs, reports, extensions, and config.json
- c84459e: Define one contribution-ID grammar (lowercase kebab-case segments separated by dots), enforce it as an error in `pst extensions check`, resolve host-published refs without owner prefixing for every contribution kind, rename first-party ids to the grammar (extension API 1.0.0-alpha.6), and migrate stored automation scopes, runs, schedule and skill preferences to the renamed ids.
- 19ee208: Make grouped collection displays and board rules extension-owned instead of workspace and status special cases.
- 99d8075: Revise workbench composition, package delivery, navigation, typed controls, and placement lifecycle across the extension API.
- 99d8075: Replace hybrid pages with separate static and resource pages, explicit parents, and panels that follow the selected resource when closing tabs.
- 99d8075: Replace the placement lifecycle flags with one explicit model: static items declare `presence`, resource bindings require `cardinality` and own their Add panel `add` action, page slots use `openOn: "page-resource"`, keybindings execute navigation `action` values, and region size policy moves to mode and host `regionSettings`.
- 99d8075: Replace Extension Lab with five complete showcases and support mode themes and chrome.
- 01911e8: Add typed workbench pages, panels, locations, regions, and navigation validation.
- 6c42fb6: Expose host-managed extension upgrades through the CLI.
- 99d8075: Unify Core and extension view authoring, compose Sidenav placements as vertical sections, move Lab and Tickets onto canonical page navigation, hide template settings without a provider, keep new tabs at the right edge, and render one tab status glyph.
- 1d30451: Add a mount-scoped `artifacts.read` webview capability with typed client reads (list, readText, imageUrl), host-enforced mount confinement, size limits, a raster-image allowlist, and short-lived signed image URLs

### Patch Changes

- 272f9a4: Roll back failed dashboard extension contribution refreshes.
- 99d8075: Hide single panel tabs by default with an alwaysShowTabs option and center status bar items vertically.
- 2ac2e6a: Fix local development startup, source extension refresh, coverage reporting, and built-in CLI command routing.
- 05d1699: Open the dashboard on the API's own origin and remove the separate dashboard server and its `--dashboard-port` option.
- 99d8075: Simplify the Kiln showcase and add a Three.js editor with a fixed-height animated track timeline.
- 99d8075: Hide single panel tabs and omit empty attached side panel headers.
- 99d8075: Fix Planner property controls and honor declared ticket file selection.
- 99d8075: Fix ticket navigation, file refresh, workspace actions, and session opening and closing.
- 2ac2e6a: Render extension-owned template and resource parameters as modal dropdowns.
- 99d8075: Fix page panel closing and explicit navigation; validate public extension examples and authoring guidance.
- 99d8075: Allow hosts to disable Side Panel detachment and customize its bubble icon.
- 99d8075: Keep single session and terminal tabs visible in project mode.
- 327d8dc: Refresh a repo-local extension in its own directory, serve only the commands its source defines now, keep one enabled provider per extension id, and show each extension's source folder.
- 8838c64: Add project-owned file and resource capabilities to dashboard extension webviews.
- 99d8075: Unify mode panel policy, preserve visibility controls in custom navigation, and use layout state for docked panels.
- 99d8075: Preserve Side and Secondary panel visibility and selected tabs through Back and Forward navigation.
- 99d8075: Remove the helper sentence from editable workflow status settings.
- 2ac2e6a: Report missing terminal working directories without stopping Prompt Studio.
- 41e1e8f: Show resource actions on tree rows while preserving file selection and workspace permissions.
- 99d8075: Open an empty dashboard chat panel with a session tab and keep workspace Changes and Files fixed.
- 99d8075: Hide template settings without editable extension templates and remove runtime template creation.
- 8e003d4: Replace the Ticket board settings panel with state commands on each ticket status
- 92c0967: Preserve untouched Markdown source and let users wrap table rows.
- 99d8075: Keep Files and Changes independently closable on workspace pages.
- ec192eb: Serve the dashboard correctly from a source checkout on Windows. Filesystem
  asset keys were `\`-separated while requests look them up with `/`, so every
  nested asset fell through to `index.html` and `pst serve` rendered a blank
  page.
- 3bd3d7e: Support running pstdio from a source checkout on Windows: `.cmd` command wrappers, safe resolution and cmd.exe argument escaping for npm `.cmd`/`.bat`/`.ps1` shims, copied (not symlinked) extension files in the runtime cache, and hidden console windows.

## 0.30.0

_2026-08-27_

### Minor Changes

- 3e31835: Add CLI, SDK, and dashboard clients for automation tokens, runs, and managed connections.
- 42dfbd6: Wire managed connections and durable automation into API routes, startup, and extension command execution.
- 5329cb7: Replace overlapping extension UI contracts with alpha.4 views, placements, navigation, and shared workflow statuses.
- d429bb5: Add persistence and public contracts for remote execution, managed connections, and automation runs.
- 40e4fd6: Add provider-backed workspace creation.
- d7a5b16: Move template content and editing workflows from core into owning extensions.
- d7a5b16: Move ticket templates and mutating command metadata into Planner.
- d7a5b16: Load marketplace releases and default extensions from the extension catalog.
- d7a5b16: Add generic resource menus, dashboard anchors, and contribution diagnostics.
- d7a5b16: Add extension package files, host state, safe worktree cleanup, and scoped repository files.
- 936fd7b: Add host-managed extension connection services with policy-bound requests and secret storage.
- b870bbc: Persist and manage provider-backed remote workspaces.
- 244f93a: Run, follow up, cancel, and recover sessions without a local workspace path.
- d63d57d: Remove the host workspace mode and target workspace actions with workbenchResourceKinds.workspace.
- 545d925: Pass command and middleware parameters as the second handler argument across the extension API.
- 2d8e585: Ship a tested remote execution extension example and include examples in packaged images.
- 5ef3bec: Add durable scoped automation execution, token policy, idempotency, and cancellation services.
- 545d925: Add stable workbench views and migrate extension navigation.

### Patch Changes

- 004b96c: Preserve extension command responses, register extension shortcuts, and restore artifact workflow behavior.
- b9a58c6: Scope session harness reads to the enabled project runtime.
- 5329cb7: Fix default repo-local extension installation, removal, enable, and disable lifecycle.
- d3fc6bd: Select dashboard projects without opening the project picker as an intermediate panel.
- 41afefb: Centralize extension lifecycle transitions and prevent stale settings state.
- a935c4f: Separate API app configuration, host, lifecycle, and dependency contracts.
- 24fcc75: Fix PS-296 workspace, terminal, shortcut, chat tool, and skill ownership regressions.
- 362f369: Persist non-secret desktop project and resource selection across application relaunches.
- 82138c3: Update the Bun toolchain requirement to 1.3.14.

## 0.29.0

_2026-08-25_

### Minor Changes

- 8db7aa1: Add a typed webview client (`createWebviewClient`) with react-query hooks to the SDK and expose the owning extension id to webview guests.

### Patch Changes

- 07281b1: Restore the marketplace upgrade path for extensions whose records were created by discovery, and report user-global extension scope correctly.

## 0.28.0

_2026-08-24_

### Minor Changes

- 88e89b2: Add workspace file browsing, stable Monaco editing, file and folder actions, drag-to-move entries, file icons, live change badges, current and fork-point Changes views, and macOS Finder reveal.
- c257623: Fetch default extensions from Git, add concurrent Available installs with contribution details and upgrades, preserve data across clean reinstalls, and seed isolation with a repo-local notification example.

### Patch Changes

- b6ab04a: Use the new Prompt Studio slogan in product metadata and the built-in Prompt Studio skill.
- c257623: Show a readable label when an extension uses an incompatible API version.
- 4f0094a: Allow project creation without detected harnesses, preserve project selection controls, and block input behind overlays
- dd7fa91: Support extension command file parameters through the parameter editor, workbench upload preparation, and command-scoped API storage.
- c257623: Prevent project picker backdrop clicks from reaching the page and print authenticated isolated dashboard URLs.
- c257623: Keep the settings overlay fixed while panel content scrolls, and keep the Extensions toolbar visible without overview counts.

## 0.27.0

_2026-08-21_

### Minor Changes

- 76b5f72: Add editable rich Markdown tables and native heading navigation.
- de6a77b: Version the extension API as `1.0.0-alpha.1` and refuse extensions that declare a different version or a range.
- 26e949f: Stop adopting new extension source automatically. A changed folder in the extensions root is offered as an update in the extension panel, and installs pin to the commit they resolved to.
- b0457fc: Add explicit event-driven refresh contracts for native extension renderers.
- d34a989: Support attempt orchestration with atomic extension claims, session anchors, workspace filters, managed skill refreshes, and repo-owned planner automation.
- fcd283d: Let panels place every native renderer through one renderer reference.
- 86f01d9: Remove unwired extension renderer surfaces and legacy navigation metadata.

### Patch Changes

- 8b7adf9: Add the atomic workbench navigator: mode and resource commit together with one layout-scope rotation, incompatible modes restore their last or default compatible resource, and history replay uses the same transaction
- 8b7adf9: Add composition conformance fixtures: two Lab modes over one shared resource, a cross-extension inspector in the Planner ticket slot, and the tests that lock both in
- 8b7adf9: Add extension composition contracts: resource kinds with semantic slots, resource-panel contributions, plural mode recipes, navigation targets, hierarchy providers, one shared renderer base, and one reference rule with stable composition diagnostics
- 8b7adf9: Update the extension authoring skill, reference docs, and testbench to the replacement composition contracts
- 8b7adf9: Add the workbench composition resolver: one reconciliation pass restores required placements on every context activation, panel menus follow their owner panel, and layouts from older schema versions are discarded
- 883e31b: Add explicit row activation callbacks for data table and Kanban renderers.
- 8b7adf9: Migrate the dashboard extension modules to the replacement composition contracts
- 62e813b: Keep ticket breadcrumbs in sync after creates and renames.
- 70135ed: Restore closed optional composition panels from Add Panel.
- b0457fc: Keep editor focus and selection across saves: the markdown editor no longer reports the initial content import as an edit, saves of unchanged content are skipped, refresh events during a save are treated as self-invalidation, and a reload only remounts the editor when the content actually changed.
- 8b7adf9: Declare Planner and Extension Lab composition with resource kinds, slots, and mode recipes, and move the Lab status bar to a typed status item
- 7cb9939: Replace renderer-owned command bindings with private callbacks.
- 9a09dbf: Prevent browser connections from blocking graceful runtime shutdown.
- 8b7adf9: Preserve editable file drafts, focus, and revision-aware refreshes across save and recovery.
- 8b7adf9: Open browse-root resources from tree items and render group-null tree items at the root without a heading
- 8b7adf9: Serve every extension runtime consumer from one invalidated project snapshot catalog
- e2b8668: update Prompt Studio product descriptions
- 4dc237f: Share renderer invocation context contracts across first-party renderers.
- b0457fc: Fix ticket view UX: enum dropdowns are portaled so panels no longer clip them, tree node resources share the host's canonical URIs so reopening a ticket from the sidenav keeps its properties menu, navigation entries render above the active resource's tree, and reopened documents mount from a content cache instead of a spinner.
- fcd283d: Restore the Tickets breadcrumb root and let tree items opt out of the Extensions group with `group: null`.
- 7c538c9: Unify extension navigation targets and placement strategies.
- 62aedfb: Make composition the sole owner of panel placement and expose placement-aware panel queries.

## 0.26.2

_2026-08-16_

### Patch Changes

- 1d01fc6: Load sandboxed extension webviews across Chromium, Firefox, and Safari/WebKit without cookie authentication.
- 1d01fc6: Close active runtime connections during graceful shutdown

## 0.26.1

_2026-08-14_

### Patch Changes

- b1ea645: Allow authenticated opaque extension webviews to load their read-only runtime assets.

## 0.26.0

_2026-08-13_

### Minor Changes

- 660ec29: Add the secure Electron lifecycle and runtime client foundation.
- 0ade6ec: Add a watch-based extension development workflow with dependency recovery.
- cf7f9d4: Secure local runtime REST, SSE, WebSocket, and extension process transport.
- 0818856: Redesign extension settings with a grouped list, per-extension detail page, default-on automation toggles, and retry/attempt-fix actions for load errors.
- 660ec29: Package the desktop sidecar and isolated development workflow.
- 5e57bf7: Let extensions contribute their own settings sections through a `settingsSections` contribution that panels opt into with `section`, and group the planner's Ticket status and Ticket tags panels under a Planner section; adopt status ring and level bar glyphs as the default status and tag icons
- 4e25f08: Discover, share, promote, and gracefully stop one authenticated ephemeral-port runtime.

### Patch Changes

- 0cfd2c8: Persist Side Panel tabs, presentation, session selection, and chat drafts while showing ticket workspace sessions.
- e66bcae: Validate extension dashboard capability compatibility during extension checks.
- 0917cfb: Recover navigation when persisted extension modes are no longer registered.
- aadc46f: Clean stale attachment dispatch rows after session reattach.
- 541ec5d: Honor extension panel placement when registering and opening workbench tabs.
- 1b8ac94: Rebuild managed extension webviews when source files, manifests, lockfiles, or dependencies change.
- 78e3af9: Rework the Extension Lab into a single Lab mode: native activity items with a project-home shortcut, a status strip, panel menus for creating artifacts and picking cameras, and a Side Panel artifact inspector.
- e777925: Reconcile extension-owned layouts in local dashboard storage.
- 1de89fd: Keep extension replacements available, recover deleted project selections, and keep packaged dashboard API routing runtime-owned.
- 0665a9a: Keep active chat turns sticky and preserve live follow-up order
- d9b7d32: Restore terminal connections in Vite development through runtime WebSocket configuration.
- 9bfcaf1: Build every command parameter form from param editor rows so ticket actions like refine and break into sub-tickets match the run attempt form
- c9fffc3: Keep run parameter menus interactive above dialogs and add icon-aware searchable grouped selections to the standard editor layout
- f924ca2: Show the created-at date in the ticket properties panel next to the updated-at date
- 6603da2: Show the latest workspace session status on ticket cards and open that session in the Side Panel from the workspace badge indicator
- d248bdd: Route extension file ownership mutations through a dedicated domain service so upload/delete own their persistence and live-sync events instead of route handlers
- 5e57bf7: Rebuild the tag editor as flat hairline rows with a combined colour/icon swatch, an appearance popover carrying status ring and level bar glyphs from the new prompt-studio-icons font, inline renaming of tag definitions, a shared segmented control, and one header save bar per settings screen that marks unsaved edits and offers Reset
- cf7f9d4: Bind the runtime before database startup while publishing only after database ownership is acquired.
- 650bbfa: Keep extension sidenav navigation visible in custom modes.
- 7bf5d83: Warn when extension panels use empty eligibleLocations and document panel role choices for extension authors.
- 6766c64: Preserve actionable Bun diagnostics when managed extension webview builds fail.
- b8059df: Ensure workspace terminals use their effective directories and render content when the bottom panel first opens
- 6216218: Route extension template and skill catalogs through the runtime snapshot.
- 78e3af9: Improve Extension Lab modes and Glass Lab artifact workflows
- 78e3af9: Keep first-party extension UI dependencies aligned with the host UI package
- 8d1b072: Show Panel icons in tab dropdowns and on added Sub Panel tabs; render data tables instantly with a skeleton while the first query loads
- 660ec29: Rebuild only webviews affected by extension dependency changes.
- 8d1b072: Add workbench foundations for extension mode chrome: panel icons, native activity items with a host-rendered rail, mode-scoped activity/status regions with sidenav ownership, Side Panel resource inspectors for side-only kinds, native-bodied panel menus on webview panels, a guard that keeps Sub Panels out of Locations, instant cached rendering for table and controls panels, and reconnecting extension webviews after iframe reparent reloads.

## 0.25.2

_2026-08-04_

### Patch Changes

- 0ac6992: Keep auto-started API processes alive after the launching CLI exits while preserving correlated startup diagnostics.
- 225af02: Refresh installed extension revisions when source files reload.
- 225af02: Support extension DataTable multi-selection actions end to end
- 053867b: Stabilize extension webview builds and browser test process cleanup.

## 0.25.1

_2026-07-28_

### Patch Changes

- 08a0fdc: Limit the session tab dropdown to the five latest sessions and give it a fixed width so long titles no longer stretch the menu.

## 0.25.0

_2026-07-28_

### Minor Changes

- 488d0cb: Add vertical split resizing, persistent Secondary Panel state, and terminal tab restoration
- ec66e9e: add resource preview tabs and project-stable Side Panel arrangements
- fdec3b2: Derive ticket and workspace breadcrumbs from canonical hierarchy edges with atomic linked-resource history.
- 7e9c33b: Add a first-class workbench data table renderer for modules and extensions
- 43a57b9: Rename the data renderer API to kanban renderer and adopt the saved-view Kanban design.
- 397e448: Generalize the Side Panel controller and preserve its live host across attached, floating, and closed modes.
- da4ea62: Keep global collections persistent and show selected-resource trees in the Sidenav
- 336b8be: Place resource actions beside rows and selected breadcrumbs
- da4ea62: Rename Sidebar to Sidenav and add persistent Sidenav visibility and ordering
- 73bc10c: Preserve mode-owned layouts while switching panels without resetting project chrome.
- 1525fed: Restore resource-owned panel layouts across navigation scopes
- aaf9e96: Match the canonical desktop workbench geometry and migrate layout contracts to Region terminology
- d5455b0: Render create forms from the full param vocabulary and the resource's own editable attributes: add markdown and files field types, localize field and chrome copy, and reject unsupported param types instead of dropping them.
- 0e8df32: Add composable Panel tabs and shared add-panel discovery.
- b4b601b: Unify Workbench panel authoring, presentation, navigation, and persistence APIs
- 2cd0050: Extract planner automation into a repository extension and derive work activity from live sessions.
- 920fdb7: Keep the full-height Side Panel live while it closes and reopens from Nav Chrome.
- ac90b19: Put navigation history, breadcrumbs, and region controls in persistent Nav Chrome
- 9c5337a: formalize extension roles and persist project-scoped workbench navigation

### Patch Changes

- b22eff8: Persist the Secondary Panel state and keep it closed on first dashboard open.
- 39de767: Restore ticket interactions and settings, add renderer-owned create forms, and refresh local extension modes.
- f0c6bbf: Fix OpenCode skill status guidance and interactive question responses
- da4ea62: Move the project selector from the Sidenav into the global navigation header.
- 7497fd4: Show complete workspace IDs and add JSON output to workspace listings.
- 7e9c33b: Fix multi-step queued follow-up reordering across queue position gaps
- 8b9e6de: Refuse concurrent PGlite database openers with an owned process lock
- d9e33d5: Show active keyboard shortcuts when hovering sidebar rows
- 39de767: Prevent the project picker from reopening after switching projects
- 3acfedb: Add configurable harness run parameters, dynamic provider-qualified model catalogs with model-specific thinking levels, concrete model defaults, and isolated dev seeding.
- 7e9c33b: Improve chat transcript rendering, queued follow-up display, and DataTable interactions.
- 5141b36: Migrate the chat UI to the latest design system. Sync the dark-mode neutral and status-border color tokens (and a new `bg.elevated`) to the Pencil source of truth and make the primary accent mode-independent; rebuild the composer so the model, attach, and send controls share one 28px row with the editor; move the workspace hub to wrap the composer with the workspace selector, an open-workspace icon action, and ready/setting-up/failed states; replace the "Working…" label with an elapsed-run-time indicator; and add a `ConversationBrowse` scrubber. Breaking: `ChatPanel`/`ChatInput` drop the `repoMenu` prop and `ChatWorkspaceHub` replaces `changesLabel` with `workspaceControl`.
- 8f4b5f8: Keep the workspace terminal opener available after closing an auto-opened terminal.
- 09043c8: Add session creation to expanded Sidenav Sessions groups
- 3acfedb: Validate harness select params before registration.
- 0e8df32: Fix workbench navigation, panel menu placement, terminal actions, and extension webview scrolling
- 7e9c33b: Add DataTable renderers for Param Editor-backed JSON, theme-aware color scales, categorical colors, and visualization palettes
- 1014f2f: Carry recovery and validation steps in shipped messages and skills instead of pointing at repository-only files

## 0.24.0

_2026-07-09_

### Minor Changes

- 9b18789: Add host-owned workbench terminal tabs with workspace-scoped PTY sessions, workspace-only terminal chrome, faster terminal first paint, and Extension Lab cleanup that opens host terminals instead of rendering its own xterm route.
- bdfaf8d: Add a native workbench `controls` render surface: extensions contribute command-backed control panels (query/update/apply/reset) that render through the @pstdio/ui ParamEditor, and the check/metadata pipeline threads `controls` records end to end. ParamEditor also gains range, segmented, action, anchor-grid, vector, and file-drop inputs under `param-editor/inputs`.
- bdfaf8d: Rework extension control panels to mirror tree/file renderers: rename the `controls` contribution to `controlsRenderers` (a reusable, placement-free renderer) and place it with a `view` via `controlsRenderer: "<id>"`, so the standard resource-companion path opens it. Resolve localized labels in controls query results, and let resource param chips open their target resource from the panel.
- 9b18789: Add the workspace terminal foundation: host-owned workbench terminal surface backed by the Bun PTY supervisor, `terminal.session` webview capability with host→guest event delivery, `ctx.terminal` runtime wiring, and `createTerminalSessionBridge` in the SDK. The workspace-mode example replaces its static terminal mock with the real surface, and dashboard extension contributions now stay live during same-project metadata refreshes.

### Patch Changes

- ab0193c: Rename bundled core extensions to Prompt Studio labels and stabilize provision hooks.
- ab0193c: Filter dev-only files from installed and packaged extension source copies.
- bdfaf8d: Center dynamic module story header controls vertically.
- 1597b7c: Add workspace reports for agent handoff artifacts.
- bdfaf8d: Refine tree navigation row spacing
- 51d5a3f: Preserve workspace context for nested extension commands.
- bdfaf8d: Use square full-width rows for dropdown menu items
- 0b4be1a: Consolidate API workbench extension metadata mapping through the shared extensions builder.
- b073546: Harden API startup diagnostics, PGlite shutdown handling, and extension reload storm controls.
- dcd55b6: Make Knip dependency and export checks actionable
- 4cb3f17: Stop the chat panel from blanking and remounting on follow-up submit. The session messages hook now preserves the rendered conversation across same-session reconnects, and the message animation hook is StrictMode-safe so the optimistic fade-in doesn't get silently dropped.
- 51d5a3f: Show sidebar row shortcut badges on hover and remove menu chevrons.
- 51d5a3f: Resolve repoFiles for extension commands run from inside a worktree-backed workspace: a worktree now maps to its owning registered repo and mounts its own working tree, so `pst tickets save`/`pull` work from a workspace instead of failing with "This command must be run inside a project repository."
- 51d5a3f: Clear workspace provisioning state when reprovisioning throws.
- 3743e92: Restore each project's previously open workbench view when reopening or switching projects.
- bdfaf8d: Add a full-width ListRow variant for square command palette, project switcher, and searchable menu rows.
- 9b18789: Skip fork-point diff requests for current-branch workspaces, register the history story close command locally, and clean up terminal streams on disconnect.
- 51d5a3f: Fix a skill showing "Out of date" in the dashboard when its installed version already matches the catalog — the badge now compares versions instead of file content, so cosmetic drift no longer flags an update. Also drop the redundant "Skill updated" toast and refresh the skill viewer after an update so it no longer shows the stale version.
- 51d5a3f: Stamp the host workspace id into a worktree's `.pstdio/config.json` on creation so CLI and extension commands run from inside the worktree resolve their current workspace without a flag. The execute endpoint resolves the worktree path from the workspace id and threads both into the command environment, surfacing `ctx.workspaceId` to commands.
- bdfaf8d: Remove notices screen and tighten foundation UI styling
- 9b18789: Name workbench terminal tabs after their running foreground process and update them live, VSCode-style (e.g. `zsh` while idle, `opencode` while it runs).
- 879312c: Add a React xterm.js terminal surface (shipped as `@pstdio/ui/terminal`): a high-level `<Terminal />` component plus a lower-level `useTerminalSession` hook for advanced webviews, consuming the `terminal.session` bridge surface.

  Update planner extension button variants for the current Chakra UI recipe surface.

- 51d5a3f: Provision agent skills through an awaited workspace lifecycle so a session never starts before its skill files exist — fixing the intermittent "Unknown skill" in worktree-backed sessions. Workspace creation now emits an awaited `workspace.provision` event (harness extensions sync their own skill directory) before the workspace is marked ready, session launch waits for readiness, and background setup runs on a non-blocking `workspace.ready`. Harness extensions own their file contributions via the new `ctx.skills` and `ctx.workspaceFiles.syncDir` SDK surfaces, so the host no longer hardcodes `.claude`/`.opencode`/`.agents`.

## 0.23.0

_2026-06-28_

### Minor Changes

- aec472d: Add durable notification center and inbox workflows.
- 21d7d58: Refactor the dashboard sidebar into one mode-reactive widget: a single sidebar composes its header/body/footer from mode-gated contributions (project/session/workspace plus extension-declared modes such as ticket). The session list becomes one collapsible "Sessions" group shown/hidden as a unit; search · new-session are header-region contributions (mirroring the footer) rendered as stacked rows under the project selector, so search stays available in every mode including extension modes like ticket. The workbench left side-panel header now sizes to its content to host the stacked cluster.

### Patch Changes

- 21d7d58: Cap the breadcrumb title at 15rem so long titles (e.g. tickets) truncate instead of stretching the header
- aec472d: Fix notification review actions, extension attribution, and merge completion handling.
- 21d7d58: Refine workbench chrome: compact padded outlined area tabs, a non-fullscreen settings dialog with no breadcrumb and sections expanded by default, eye/eye-off + item icons in the tab and tree hide/show menus, and a tighter tree renderer (no top margin)
- 21d7d58: Keep create workspace dialog controls small and let repository menus open at full height.
- 56fd893: Share searchable modal chrome across dashboard overlays
- 21d7d58: Align dashboard sidebar sizing and remove disabled button hover styling.
- 02a9000: Align data renderer filter menu styling, overlay radii, and workspace list context menus.
- 21d7d58: Allow sidebar header search to be hidden from its row menu
- 02a9000: Keep sidebar action controls fixed in the dashboard header.
- 21d7d58: Allow tree views to opt into host header and footer rows.
- 71f4e5a: Reset ticket document editor state when switching between ticket files.
- 56fd893: Keep ticket sidebar files and workspaces fixed.
- 21d7d58: Use compact chat input corners and hide empty attachment tray.
- 56fd893: Move notifications below search in the dashboard sidebar.
- 21d7d58: Keep collapsed main panel controls right-aligned when the main header has no tabs.
- 02a9000: Use the xs border radius for menu surfaces to match popovers.
- 5c87e98: Keep workspace command palette opens in the singleton project view.
- 21d7d58: Add onboarding stories for tree customization, palette resources, and extension contributions.
- 56fd893: Set tooltip border radius to xs.
- 21d7d58: Vertically center the project picker modal's close button so it aligns with the middle of the search field instead of sitting at the top of the header
- 21d7d58: Project picker modal: move the Create Project action into a dedicated footer button instead of a row at the top of the list, and tighten the footer padding to xs
- 02a9000: Keep the sessions-mode sidebar list visible
- 5e7983a: Fix linked ticket resource panels
- 149410f: Differentiate single and multi-select tag controls.
- 21d7d58: Group the session bubble dropdown by workspace: lead with the active workspace's sessions, then list the rest of the project's sessions in a second group below instead of hiding them
- 56fd893: Implement the extension `sessions.list()` command-environment API (returns the project's sessions with their anchors), and open sessions hinted with `sessionSurface: "floating"` in the dashboard's floating panel instead of switching to sessions mode
- 21d7d58: Sidebar project control is now two standard sm ghost buttons: the project label activates project mode, and a chevrons-up-down affordance opens the project selector.
- 21d7d58: Sidebar tree renderer gains a header region that mirrors its footer (compact rows, no padding); the dashboard's search / new-session rows move out of the left-header into it. Right-clicking the tree now hides/shows header rows, footer rows, body categories, and top-level nav entries (Tickets, Sessions, Workspaces, extension boards/links) via explicit canHide; individual leaf items stay non-hideable. Modals also get a 1px border.
- 21d7d58: Fix workbench header project button height
- 21d7d58: Remove shadow styling in favor of border highlights
- 02a9000: Render tree empty states as compact placeholder rows.
- 21d7d58: Hide empty tree and tab visibility menus
- 02a9000: Move workspace creation into the Workspaces sidebar row action.
- 21d7d58: Fix workspace-mode session sidebar customization and keep new session drafts scoped to the open workspace.
- 21d7d58: Show data renderer sorting as Sort by with directional A-Z/Z-A icons, and list dashboard workspaces oldest-first by default.
- 21d7d58: Fix dashboard sidebar showing every session after switching between workspaces: refresh the sidebar when the primary resource changes so the session list rescopes to the newly opened workspace, and show a "No sessions yet" placeholder when the scoped workspace has no sessions

## 0.22.0

_2026-06-23_

### Minor Changes

- b51460e: Allow creating a project when no coding agents are installed; agents can be added later in Settings > Agents.

### Patch Changes

- d2cea90: Prevent ticket title flicker and ignore fenced code blocks in generated titles.
- 213e8d3: Converge dashboard and workbench extension contribution wiring onto a single host adapter so data renderers, tree renderers, file renderers, and command-palette resources all register through the same path.
- 94a7c37: Fix opening a ticket from a data renderer: the row click no longer re-lifts an already-resolved resource, so the ticket view opens again.
- 213e8d3: Fix modal data-renderer create flows opening created resources.
- 0ca1dca: Fix session attachments: agents now read images as images (extension-correct path), image previews render on sent messages, attachment bubbles sit inside the chat input, draft removal works, and conversation loading no longer crashes on sparse message patches.
- d2cea90: Keep refreshed resource placements self-consistent and derive planner titles from visible markdown text.
- d2cea90: Preserve ticket editor focus while updating saved title.
- aa22c92: Show old and new image previews in workspace diffs.
- 4f3df78: Fix session lifecycle extension hook dispatch.
- cc229d5: Persist manual ticket ordering after planner board drag-and-drop.
- 7dee8b3: Harden the Mermaid renderer: switch to `antiscript` security level, repair the SVG XML so HTML labels render in `<img>`, and keep the fullscreen diagram inside the surface.
- 0ca1dca: Treat missing persisted session files as unsubmitted when deleting session attachments.
- 776eda8: Route all workspace and workspace_sessions sync emits through the service seam and log a `sync_emit_skipped` warn when a DB write is a no-op.
- 7d4e231: Fix extension exports and remove the dead toggle panel shortcut.
- 36487b3: Use outline and primary button variants instead of solid buttons.
- aa22c92: Limit image diff preview payloads, ignore invalid image preview sources, and map image files to the Seti image icon.
- 0ca1dca: Handle concurrent session attachment resolution for the same file.
- 0ca1dca: Restrict session attachment uploads to supported document, image, and code files.
- 0ca1dca: Add prototype session attachments across CLI, dashboard, API queueing, and harness dispatch.
- 0ca1dca: Fail a single queued session whose attachment cannot be resolved instead of aborting the whole drain loop.
- 0ca1dca: Ignore stale persisted dashboard resources after reload.
- 7d4e231: Standardize workbench shortcut defaults around safe cross-platform chords; the command palette now opens with `Mod+K`, and the extension runtime warns when contributions use browser, OS, or developer-tool reserved chords.
- 7a0f4e1: Fix chat session chrome and modal overlay regressions.
- dfe19de: Validate extension command params at the runtime trust boundary so invalid payloads return `rejected` outcomes instead of failing inside handler code.

## 0.21.0

_2026-06-17_

### Minor Changes

- d8383a9: Extensions can contribute file icon themes that render in workbench file trees. New `pstdio-base-themes` extension ships Monokai, Solarized Light/Dark, Dracula, and the Seti file icon theme (the default for file trees); appearance themes/icons were removed from `extension-lab`. The theme picker now groups entries by light/dark.
- d8383a9: Project templates now override same-named extension-contributed templates for that project only (resolved by name); a default set on the shadowed extension template follows the name onto the override. Editing an extension-contributed template's content now forks it into a project template instead of failing, so saved edits persist for that project.

### Patch Changes

- d8383a9: Improve recent sessions start page rows.
- d8383a9: Scope ticket board state to the active project.
- fdac48b: Install default extensions during startup and before listing agents.
- 4b480cd: Move extension diagnostics into their owning cards.
- d8383a9: Apply extension template metadata when creating content overrides
- d5cbc8f: Preserve extension user data: a missing source no longer prunes a data-bearing install, the instance foreign keys now restrict instead of cascade, and uninstall keeps data by default with an explicit opt-in to delete it.
- d8383a9: Show canonical extension CLI namespaces in root help.
- d8383a9: Align chat, diff, avatar, badge, tag, and Monaco editor colors with active theme tokens.
- d8383a9: Keep dashboard projects visible after sync collection idle periods

## 0.20.0

_2026-06-16_

### Minor Changes

- 2cbc762: Allow project settings to update installed extension skills from the dashboard.

### Patch Changes

- 2cbc762: Keep session bubble workspace selection local
- 2cbc762: Open the latest linked session when opening a workspace.
- 42aff47: Show current and installed skill versions in skill details
- 2cbc762: Show backend connection loss in the dashboard status bar.
- 42aff47: Hide the dashboard status bar.
- 2cbc762: Refine workbench theme chrome and session bubble borders.
- 2cbc762: Fix extension-created sessions to start from the linked repo path.
- 2cbc762: Nest ticket-linked workspace breadcrumbs under the planner ticket ancestry.
- 2d78f9a: Drop the framework's hardcoded `ticket` slot inference and open `templateTypeSchema` to a string so extensions own their own template types and slot ids.
- 28b38cb: Let extension settings panels declare a sidebar `icon`; default to `Sliders` when omitted, and set `list-checks`/`tag` on the planner's status and tag panels.
- 42aff47: Open ticket card workspace badges as workspaces
- 42aff47: Remove the success toast after creating a workspace
- 2cbc762: Fix main-left ticket workspace creation prompts.
- 42aff47: Route planner ticket details through a resource-owned sidebar mode
- 2cbc762: Open data-renderer row actions with command params modal.
- 2cbc762: Render the backend connection status as a compact status-bar tag and keep the session bubble above the status bar.
- 2cbc762: Copy planner ticket files into newly created worktrees.

## 0.19.1

_2026-06-15_

### Patch Changes

- 5f60df8: Cache the harness registry per scope and memoize harness availability detection so session and agent endpoints stop rebuilding the registry and re-spawning `<cli> --version` on every request.
- 5f60df8: Fix command dialog harness dropdown clipping.
- 5f60df8: Navigate to selected workspaces from the session dropdown.
- 5f60df8: Show planner ticket titles and resource icons in the main-left ticket panel.
- 5f60df8: Fix planner ticket sidebar sections, board actions, workspace menus, placeholders, and diff badges.
- 5f60df8: Avoid bundling unused dashboard icons and fix menu item ARIA roles

## 0.19.0

_2026-06-14_

### Minor Changes

- 989ffbe: Show linked workspace badges with diff totals on ticket board cards.

### Patch Changes

- 989ffbe: Enabling an installed extension now resolves the source from the host's own PSTDIO_HOME (and rejects sources managed by a different home), so a pst client running against another home can no longer register foreign extension paths that produce duplicate extension ids.
- 989ffbe: Keep extension-backed dashboard pages open when extension metadata refreshes.
- 989ffbe: Harness selector: new session drafts start from the last explicitly selected agent/model instead of the project defaults, and the selection no longer resets to the default model after the first message (view refreshes only adopt fields the backend actually changed, and an unknown model list no longer clobbers an explicit pick).
- 989ffbe: Bundle and install the Codex harness extension (harness-codex) as a default extension.
- 989ffbe: Remove the KNOWN_AGENTS registry: skill setup is driven by harness-declared skill directories and follows the harness lifecycle — skills install for project-enabled harnesses and are removed from a harness's directories when its extension is disabled or uninstalled. /agents/info now reports each harness's skills layout and CLI agent commands accept any installed harness id.
- 989ffbe: Skip stale extension sources without manifests

## 0.18.0

_2026-06-11_

### Minor Changes

- fcc68a9: Add a host-native file renderer primitive: extensions declare a `fileRenderer` view body backed by load/save commands, and the workbench renders editable markdown (MarkdownEditor), editable code (Monaco), or read-only images by file type — no webview.
- fcc68a9: Add the terminal session backend: `ctx.terminal` SDK surface, `TerminalSession*` contracts, and a host PTY supervisor built on Bun's native terminal API.
- fcc68a9: Right-click the empty back area of any dashboard tree view to hide or show its entries; the choice persists per tree view.

### Patch Changes

- fcc68a9: Use project shorthand when allocating planner ticket IDs
- fcc68a9: Fix the dashboard crashing on a dropped sync stream: the connection-lost screen renders above the workbench's Chakra provider, so it now brings its own and shows the reconnect page instead of a blank crash.
- fcc68a9: Stop the extension source watcher from crashing the API when an installed extension's tree contains a dangling symlink (e.g. an unresolved devDep inside its node_modules in an isolated container). Watcher errors are now routed to the logger instead of bubbling up as an unhandled 'error' event.
- fcc68a9: Fix workbench story attachment and file renderer tab state.
- fcc68a9: Make extra small buttons shorter.
- fcc68a9: Open command palette sessions in the floating session bubble.
- fcc68a9: Hide the workspace review bar for draft sessions.
- fcc68a9: Move planner-owned translations into the planner extension and capitalize Harness terminology.
- 57aabe6: Stabilize dashboard harness selectors when a selected harness cannot be resolved.
- bb253f4: Dispatch agent sessions to extension-contributed harnesses: the backend resolves namespaced harness ids from installed extensions (data migration included), per-project harness availability follows extension enablement (project-create agent selection disables unselected harness extensions; /agents/\* accept a project filter), and CLI agent commands resolve bare ids against /agents/info. The legacy agent-config storage is gone: the agent_configs table, projects.selected_agents, and the /v1/agents config endpoints are removed; skills targets and session-default fallbacks derive from installed harnesses, and `pst agents` reduces to list/setup/install-skills.
- fcc68a9: Show extension command palette icons in the dashboard
- fcc68a9: Refine the resource-first dashboard: the ticket breadcrumb follows live title edits, the ticket workspaces list updates from realtime DB events, the harness selector always preselects a value, the template picker defaults to "None" with @pstdio/ui menu items, and command params dialogs use a primary confirm button.
- fcc68a9: Render harness and repository selectors instead of a raw JSON field in the command params dialog, remember the last selected harness, and drop the raw command id shown as the dialog subtitle.
- fcc68a9: Add dashboard start page
- fcc68a9: Sort extension folders before checking duplicate extension contributions
- fcc68a9: Keep resource-scoped header actions visible when workbench chrome receives focus.
- fcc68a9: Fix session draft breadcrumbs.
- fcc68a9: Add resource-aware context menus for tree rows.
- fcc68a9: Show ticket template command params as project template dropdowns.
- fcc68a9: Carry ticket metadata on ticket-linked workspace resources so opening a workspace from a ticket nests its breadcrumb under Tickets / Ticket / Workspace.
- fcc68a9: Show ticket Workspaces empty states and reopen default tree sections when ticket views start.
- fcc68a9: Re-apply a tree renderer's default expanded sections on registration so default-expanded sections (e.g. a ticket's workspaces) start expanded even when an older persisted state predates them.
- fcc68a9: Stop the extension source watcher from recursively watching node_modules, VCS, ignored, and symlinked directories
- fcc68a9: Fix workbench Storybook focus command registration and add an onboarding document renderer story.
- fcc68a9: Render primary workbench header actions with the primary button style and tighten the create-ticket modal height.
- fcc68a9: Fix workbench tree navigation selection so active resources clear stale sidebar highlights.
- fcc68a9: Surface workspace actions (rename, archive, delete) consistently across the dashboard: the board row menu, the workspace header overflow menu, and tree context menus now share the same commands, and a new Archive action is available everywhere. The default workspace stays permanent. Renaming an open workspace now also refreshes its breadcrumb.

## 0.17.1

_2026-06-09_

### Patch Changes

- 77b930c: CLI: list extension command namespaces (e.g. `tickets`) in `pst --help`, show the namespace's commands for a bare or mistyped extension namespace, and align extension namespace help with the yargs layout.

## 0.17.0

_2026-06-09_

### Minor Changes

- ca7222b: Upgrade data renderers with schema-driven attributes, live option colors, custom empty states, list grouping controls, row actions, and dashboard bridges for extension-backed boards.
- 6e40115: Add an extension keybinding contribution API backed by TanStack Hotkeys, surfaced in extension checks, workbench metadata, and the extension testbench.
- ca7222b: Add the extension platform runtime with user and repo extension discovery, extension settings, workbench attachments, hot reload, packaged extension loading, and SDK workbench target APIs.
- d37d82b: Make the `pst` CLI dispatch domain-agnostic: the `tickets` namespace (and all its subcommands, including the draft workflow and `implement`) now resolves entirely through extension-contributed commands. Removes the built-in `tickets`/`statuses`/`tags` CLI groups and the dead legacy ticket api modules from core; only true-core commands stay static.
- 6f35233: Add command palette resource provider contributions.
- d37d82b: Add generic host primitives `ctx.repoFiles` (the invocation repo's working tree, scoped to its root) and `ctx.workspaces.list()` so extension commands can read/write project files and enumerate workspaces without domain-specific core code.
- e887758: Add extension translation tokens, bundles, locale-aware host rendering, and localized extension-lab samples.
- 6de1f50: Add command-backed extension tree renderer contributions.
- 6de1f50: Split shared pstdio skills into a dedicated default extension.
- ca7222b: Make the planner extension own ticket storage, board rendering, CRUD actions, create modal, markdown editor, status settings, tags, and detail properties.
- ca7222b: Move the dashboard onto the workbench runtime with project navigation, sessions, settings, workspace detail views, command palette actions, and persisted panel state.
- ca7222b: Add ticketless and default workspace flows, workspace status automation settings, worktree setup helpers, and CLI/API create and delete support.

### Patch Changes

- e887758: Fix workbench back and forward navigation across mode changes, dashboard ticket editors, and sessions.
- 6de1f50: Add explicit extension command palette contributions
- 900909c: Surface extension command palette resources (such as tickets) in the dashboard command palette.
- e887758: Polish the create ticket modal editor, tag selector flow, and hosted modal sizing.
- ca7222b: Fix extension file upload and storage edge cases
- 900909c: Extension menu actions that declare input (e.g. Run attempt, Refine ticket) now open the shared params dialog to collect agent/model, repository, template, and context before running, instead of executing immediately with no prompt.
- 6de1f50: Add a shared workbench extension host for testbench previews.
- 900909c: Fix ticket-attempt lifecycle and settings: bootstrap worktrees for extension-created attempts, cascade workspace/session/worktree cleanup when a ticket is archived, stop attempt-status pills blanking on workspace changes, persist status/tag reordering and the workspace-status default, and reject unsupported ticket file uploads.
- e887758: Handle deleted extension folders when loading settings
- 6de1f50: Add a Glass Lab artifact demo and testbench theme contribution browsing.
- 88ccfaa: Increase extension source reload debounce.
- 0c45ce8: Fix workbench command palette resource command ids
- 6f35233: Add prompted rename actions for planner ticket files.
- 6de1f50: Fix Docker builds by including the scripts workspace.
- e887758: Simplify diff viewer empty and loading states.
- 6de1f50: Stop command palette success toasts for extension commands
- 6f35233: Clean up default workbench actions and add the mode picker.
- 900909c: Open extension-created sessions automatically in the dashboard.
- 6de1f50: Merge core planning extensions into pstdio-planner and rename worktree setup.
- 8891110: Restore planner ticket workspace creation, bulk ticket reads, review automation failures, status caches, and image attachments.
- 900909c: Set main side panels to the primary background
- 887846e: Discover repo-local extensions live: watch every linked repo's `.pstdio/extensions` root and refresh on repo link changes so extensions added after startup register without an API restart or relink.
- e887758: Make workbench navigation resource-first: add a shared navigation contract suite and route helpers (registerResourceRoute, registerExtensionResourceView); convert the sessions, workspaces, extension board, and ticket-view routes onto them; derive extension view metadata at render time instead of storing it as history identity; replay mode-layout extension views on Back/Forward; and clear project-scoped history when the project is deselected.
- 6f35233: Add a command palette resource provider API: extensions contribute dynamic, searchable palette results via a queryCommand instead of static command entries.
- e887758: Speed up first open by building extension webviews concurrently instead of one at a time.
- 900909c: Remove the help menu entry from the sessions sidebar.
- 3f77df4: Add workspace rename support across the API and SDK.
- ca7222b: Prevent project menu from crashing without picker provider
- 900909c: Make session navigation pick the active or latest session and render static breadcrumbs as non-clickable.
- 900909c: Restore dashboard session bubble chrome.
- d37d82b: Resolve the ticket and ticket-status names for session lifecycle event payloads through the pstdio-planner extension runtime (`get-ticket` / `ticketStatus.read`) instead of the legacy ticket/status services. Resolution stays best-effort so an unavailable extension never breaks session start.
- e887758: Fix extension webview background flashing the wrong color while loading on page switch.
- e887758: Fix dashboard startup i18n and data renderer resource icons.
- 900909c: Fix workspace rename modal and API endpoint
- ca7222b: Use the generic tag editor in settings panels
- 900909c: Restore dashboard ticket location after refresh.
- 88ccfaa: Hide ticket row params for resource-backed extension actions
- e887758: Use the component icon for ticket resources.
- 900909c: Show ticket header actions in the dashboard.
- e887758: Render ticket properties in the workbench right sidepanel with the properties editor, edit tags there, and derive the ticket title from the start of the body instead of a separate input. Give default tags real icons, render them in the create modal and properties panel, and make the create-ticket modal shorter.
- 8891110: Remove legacy backend ticket tables and restore planner-owned ticket workflow automation.
- ca7222b: Fix workspace visibility, ticket creation, and settings panel regressions
- ca7222b: Remove ticket data from workspace list output
- 88ccfaa: Cancel active extension webview builds when the API runtime shuts down.
- 0f29934: Remove persistent extension webview build watchers and rebuild webviews with one-shot builds.
- 0fcf801: fix(PS-35): normalize extension webview resource.open params into the workbench resource shape so guests can open resources by type
- 900909c: Fix dashboard ticket panels and session defaults
- ca7222b: Polish command palette focus colors, sidebar tree reloads, diff loading states, resource icons, side-panel onboarding, shared control behavior, and extension lab layout styling.
- 900909c: Preserve workspace context for header/session actions and expose session resources to extensions.

## 0.16.0

_2026-06-01_

### Minor Changes

- f6ec9d8: Introduce the dashboard workbench: project selection/creation/switching, workspace and session views, date-grouped session sidebar, breadcrumb trail, workspaces board, changes/checks panels (with binary/image diff placeholders), command palette and keyboard shortcuts, help menu, in-workbench project settings including per-attempt-status icons, a host-owned toast viewport, and persisted tree/panel/last-resource state.
- f6ec9d8: Replace the ticket-shaped data renderer with a declarative, schema-driven attribute system (enum/enum-multi/string/date/number/user) whose options can be reactive sources, migrate the workbench data views and persisted store state to it, and drop saved views/favorites.
- f6ec9d8: Replace the legacy project-local automation system with an extension platform: user/repo extension discovery and load scopes, first-class extension settings, extension-provided mode layouts, host-owned workbench target attachments and header actions, hot reload, and SDK workbench/ticket APIs.

### Patch Changes

- f6ec9d8: Add the core tickets extension with bundled ticket skills and templates.
- f6ec9d8: Update ticket list status badges when custom status colors change.
- f6ec9d8: Fix extension setting upserts and source path prefix lookups.
- 88327db: Bundle installed extension entries before importing them in the packaged binary so extensions that depend on `@pstdio/sdk` (or any dependency exposed through an `exports` subpath) load correctly; first-project creation no longer fails with an internal server error.
- f6ec9d8: Group main header side panel presenter buttons on the right.
- 88327db: Surface local API error messages, clearer API startup diagnostics, and add `pstdio logs`.
- f6ec9d8: Resolve local extension dependencies when using skip install.
- f6ec9d8: Cache extension runtime imports under pstdio home and stop resolving extension SDK imports to the workspace SDK.
- f6ec9d8: Remove the extension runtime temp preservation flag.
- f6ec9d8: Add a workbench onboarding story for primary-resource side panel synchronization.
- f6ec9d8: Show button hover theme tokens in the workbench theme story.
- f6ec9d8: Move the bundled Monokai theme into extension lab and map VS Code / extension theme tokens into workbench app tokens.
- f6ec9d8: Move workspace status management into the workspace automations extension with a shared status option editor (icon/color picking).

## 0.15.0

_2026-05-20_

### Minor Changes

- 57c9122: Move workspace attempt-status automation to a host-owned extension kernel command and remove the default `pstdio-core-workspace` extension.
- e03b790: Add workbench collections primitives
- 57c9122: Add post-event refs for ticket and attempt-status lifecycle (`ticketEvents.created/statusChanged/deleted`, `attemptStatusEvents.changed`) so extensions can observe these transitions. Removes the unused `"builtin"` value from `extension_source_kind`. Hooks remain observation-only per the spec (gated operations belong on commands with middleware).
- 57c9122: Add extension lifecycle events and worktree helpers for extension-owned worktree setup automation.
- e03b790: Fold workbench keep-alive into the renderer registry: set `keepAlive: true` on a renderer registration instead of `keepAlive.register({...})` + `WORKBENCH_KEEP_ALIVE_SLOT_RENDERER_ID` bridge widgets. Subtrees read the active widget claim via `useWorkbenchClaim()`.
- b83f965: Add four workbench primitives that unblock dashboard migration: keep-alive widget host (subtrees survive area/mode changes), widened navigation dispatcher (`openTarget` / `navigate` accept resource, view, command, and compound targets), in-memory editor history (`goBack` / `goForward` / `goPrevious` / `recentlyClosed` / `reopenLastClosed`), and scoped layout persistence (`setPersistenceScope` keys layout state per project/workspace).

### Patch Changes

- e03b790: Add workbench onboarding stories, stabilize theme updates, and add widget resource reuse policy.
- 57c9122: Run extension schedules and replace the starter heartbeat plugin with lab heartbeat logging.
- 57c9122: Expose SDK API boundary helpers for settings, known agents, session filters, stream transports, sync projection, and file content access.
- 9077953: Refine project settings Harness controls

## 0.14.0

_2026-05-17_

### Minor Changes

- bdbd3cf: PS-295: SDK `followupSession` queues follow-ups against active sessions instead of failing. `POST /sessions/{id}/follow-up` now returns 200 with a `follow_up: { status, queue_position? }` envelope, allows multiple pending entries per session dispatched FIFO after each terminal transition, and the plugin dispatcher logs swallowed post-hook rejections.

### Patch Changes

- 4193d98: Add a built-in command for focusing the workbench panel.
- b8c09bd: bump mermaid from 11.14.0 to 11.15.0

## 0.13.0

_2026-05-16_

### Minor Changes

- 1cdb3c0: Add global session concurrency settings, persisted queueing, restart recovery, and queued-session UI.
- e3693cb: Add capability-gated bridge webviews for extension routes and workbench renderers.
- 2fa3aa2: Add native extension theme and file icon theme contribution support.
- 4636558: Move extension identity and compatibility metadata into package.json manifests.
- e3693cb: Add the private pstdio-workbench package and workbench foundation APIs.

### Patch Changes

- ebc2c7f: Use a shared performant splitter with collapsible dashboard panels.
- cb8b2d1: Show chat loading state before session messages hydrate.
- c256713: Replace project settings plugins with installed extension metadata.
- 2fa3aa2: Align file tree icon spacing with internal row icon sizing.
- 48ba104: Improve dashboard route workbench performance
- 11079fe: Load workspace diff bodies in the initial workspace changes request.
- 1465bb8: Virtualize command palette asset results and cap default lists
- 18fd50e: Preserve OpenCode message creation times for dashboard chat timestamps.
- 8366f27: Use property params instead of a separate ParamEditor items API.
- cb8b2d1: Preserve the `SessionChatView` instance when toggling between the attached panel and the floating bubble, so the chat no longer rebuilds (virtualizer, chat input, session stream) on every detach/attach. The chat is hosted in a single stable DOM node that is moved between the two chrome slots via `appendChild`, keeping its React state and message viewport intact across the switch.
- 31cd507: Add project Extensions settings panel with enable/disable/uninstall.
- e3693cb: Allow project updates to persist selected agent lists.
- 7fe76bc: Fix chat panel spacing, breadcrumb wrapping, and responsive ticket properties layout.
- 0535717: Enable React Scan in dashboard development mode.
- f857071: Reject unsafe agent skill names with path separators or traversal segments during install and removal.
- 2f5fbad: Restore diff loading and keep interactive diff expansion while hiding only truly large diffs.
- 9ece283: Improve session panel navigation, command palette session search, and unknown CLI command feedback.
- cb8b2d1: Make navigating between the project panels feel instant even with hundreds of sessions and many tickets.

  - `Sidebar` gains an opt-in `virtualize` prop that virtualizes the inner `TreeList` rows via `@tanstack/react-virtual`; the sessions sidebar opts in to keep render cost flat as session count grows.
  - The sessions panel defers mounting the heavy `SessionChatView` subtree one frame after the panel chrome paints.
  - The tickets panel renders its chrome immediately (no more blocking "Loading…" gate) and defers the heavy board view one frame so back-navigation from sessions/workspace feels instant.
  - The project workbench narrows `useRouterState` to a `location` selector so it does not re-render on unrelated router state changes.

- 348dbb3: Surface delete-workspace errors via the injected logger.
- 4eaf2fe: Show ticket card parent paths when parent references use shorthand values.
- 879c960: Fix ticket card session indicators to prefer running and latest active sessions.
- 57f2bb5: Resolve PGlite runtime assets through a vendored package-local directory instead of relative node_modules paths.

## 0.12.0

_2026-05-10_

### Minor Changes

- 3217943: Move the dashboard command palette to opt-in via a new `projectSlots.commandPanel` menu slot. Extensions now choose which commands to surface in the palette by listing them under `menus`, mirroring how header buttons already work. Drops the prior `commandPanel: boolean | object` field on `CommandDefinition`, the `CommandPanelContribution` interface, and the `excludeFromPalette` record field that was opt-out.
- f934e4d: Expose extension-backed project catalogs and harden ticket shorthand allocation.
- d65a8be: Add API-backed extension command execution and CLI routing
- 095fbd3: Remove package-internal skill and template catalogs now that defaults ship from extensions.

### Patch Changes

- 3217943: Surface extension commands in the command palette grouped by extension.
- 9a9087f: Stop dashboard production code from importing backend DTO internals.
- 3217943: Add dashboard extension contribution hosts.
- 2865d17: Use the Harness selector pattern for project default Harness and model settings.
- c1ef6c2: Fix session last-selected model tracking, OpenCode startup payloads, and startup error logs.
- 3217943: Promote the extension webview bridge and runtime-ui helpers from the staging `__TO_MIGRATE/` folder to public locations under `pstdio-extensions`. `bridge/host`, `bridge/guest`, and `bridge/contract` are exposed via subpath exports so dashboard hosts and guest webviews can build against them; runtime-ui's `resolveMenuContributionsForSlot`, `sortDiagnostics`, and `groupDiagnosticsBySeverity` are re-exported from the package root.
- f1b0702: Skip invalid installed extensions during project creation
- eb2f9f4: Fix markdown editor escaping underscores during save/reload, which broke links over multiple round-trips.
- 990b414: Connect the link editor plugin in the markdown editor and add a link button to the floating edit bubble for inserting and removing inline links.
- 03094d7: Prevent ignored private workspaces from being tagged during release.
- 3217943: Restore the `GET /v1/projects/:id/extensions/ui` endpoint so the dashboard's contribution hosts (sidebar nav, header buttons, header overflow, route shell, settings panels, command palette grouping) receive the full `DashboardExtensionMetadata` shape (`extensions`, `commands`, `menuContributions`, `views`, `routes`, `navigation`, `settingsPanels`, `diagnostics`). The endpoint was deleted during the merge with the new extension command runtime; without it every contribution surface stayed empty.
- 3217943: Use Rimless opaque-origin iframe handling from the upstream runtime.
- 3217943: Harden extension webview runtime serving and iframe sandboxing.
- 8adca2c: Add activity components and align semantic UI theme tokens.

## 0.11.0

_2026-05-07_

### Minor Changes

- 3e89b24: Add installed extension source reload, sync, and managed webview build watching.
- 3e89b24: Add editable extension source installation and first-project default extension enablement.

### Patch Changes

- 3e89b24: Add the durable extension schema foundation in `pstdio-db`: installed extension sources, scope-aware extension instances, extension KV/collection state, project-owned extension preferences (template/skill), `project_template_defaults`, normalized project skill files (`skill_files` + `entrypoint_file_id`), and reload events. Activity events now accept any `resource_type` string and carry `source_extension_id`; sessions and workspaces expose `anchors_json: ResourceRef[]`. The legacy `templates.is_default` column moves to `project_template_defaults` while the existing API surface continues to compute `is_default` for compatibility.
- f677fd7: Remove unsupported musl CLI platform packages.

## 0.10.0

_2026-05-07_

### Minor Changes

- c9014e1: Add a Ctrl+Shift+. shortcut to open the command palette pre-filled in command mode, and fix the create ticket and keyboard shortcuts entries closing the follow-up modal instantly.
- 716bbc3: Add a pstdio serve host option for trusted LAN access.
- 0f04d13: Add a project-scoped default Harness and default model: project settings now expose an "Agents" panel, and `createSession` (REST + SDK + plugin helper) falls back to those defaults when callers omit `agent`/`model`.

### Patch Changes

- aa8926b: Add a bundled bug fix ticket template.
- ba88077: Update the Bun toolchain requirement to 1.3.13.
- 8742952: Improve the create-proposal skill to require matching supporting resources.
- 0a1930a: Refresh plugin schedules after project and repo mutations.
- 0a1930a: Extract a new private `pstdio-scheduler` package built on `Bun.cron` and replace the in-process polling scheduler in `pstdio-api` with a thin adapter.
- f394c6a: Flatten ticket and workspace panel spacing
- 5c5d634: Promote `KnownAgent`, `findAgent`, `KNOWN_AGENTS`, `KNOWN_AGENT_IDS`, and `isKnownAgentId` from `pstdio-agents` into `pstdio-api-contracts` so UI and storage layers no longer depend on the runtime LLM package.
- 1ca60d5: Tighten the `@pstdio/sdk/extensions` surface: `ParamDescriptor` is now a discriminated union (per-type fields like `options`, `templateType`, `resourceType` only appear where valid), `CommandDefinition` is parameterized by its `params` schema so `ctx.params` is inferred without casts, and a new `commandsOf(extension)` derives typed `CommandRef`s from the extension definition. Added `defineCommand` / `defineMiddleware` / `defineHook` builders, an `apiVersion: "1"` field on `ExtensionDefinition`, capability-mixin interfaces (`UiContributions`, `BehaviourContributions`, …), and JSDoc on the public surface. `MiddlewareDefinition`, `HookDefinition`, and `ScheduleContribution` now split typed refs (`command`/`event`) from untyped string ids (`commandId`/`eventId`) so the typed path can't silently degrade.
- 0852643: Cap the session selector dropdown at 420px so long session titles do not stretch the menu.
- 7f7cfa2: Add pst npm binary alias.

## 0.9.0

_2026-04-29_

### Minor Changes

- 0b1dffd: Add activity event APIs and SDK methods for listing ticket, workspace, session, and project activity streams.
- 5f6a945: Add parent-id flags to ticket create and update commands

### Patch Changes

- 41f858d: Bound multiline sticky user messages with scroll handoff
- 92ce38e: Handle OpenCode question/todowrite UI support and make plugin command execution honor local PATH.
- 1134ae8: Allow collapsing the ticket sidebar sub-tickets section.
- f8edf81: Fix OpenCode question replies getting stuck and stale question prompts remaining visible.
- 92ce38e: Reduce xs button icon sizing in the shared Chakra recipe.
- 27d8d29: Move shortcut help to a letter-based binding so slash typing works on international keyboards.
- b7b60d0: Fix OpenCode session starts to honor configured default models.
- 1134ae8: Sort sidebar sub-tickets by shorthand and show each sub-ticket status indicator.
- 084969c: Fix ticket workspace grouping menus, filtered columns, list drag-and-drop, and list indentation.
- 0fa25d0: Add parent and sub-ticket field output to `pstdio tickets view`.

## 0.8.0

_2026-04-24_

### Minor Changes

- f86d12b: Add Mermaid block preview and inline editing support in rich text markdown editors.
- 115d70c: Add bundled `architecture-overview`, `contracts`, `research`, and `schemas` document templates for proposal scaffolding.
- 115d70c: `pstdio templates write` now accepts `--target <path>` to render a template to an arbitrary file path (relative to the current directory, parent dirs auto-created, existing files overwritten), and `--ticket <shorthand>` for the previous ticket-scoped behavior (writes `.pstdio/tickets/<shorthand>/ticket.md` and preserves the existing H1 title). Exactly one of the two flags is required. A repeatable `--var KEY=value` flag passes additional placeholders to the template. Breaking: callers that previously used `--target <ticket-shorthand>` must switch to `--ticket <shorthand>`.

  Added bundled document templates `contracts`, `schemas`, and `research` for ticket-scoped API/schema/investigation notes, and updated the `create-proposal` skill to scaffold them with `pstdio templates write --target .pstdio/tickets/<shorthand>/<file>.md`.

- 73e707e: Improve markdown editor code block authoring with inline editing, block insertion, and copy actions.
- 7676e4b: Allow dashboard users to stop active sessions from the chat composer.
- e6b9f1e: Add first-class scheduled plugin handlers with cron validation, runtime execution, and bundled schedule examples.
- 115d70c: Rename bundled template files to `name.[template|prompt].md`, split the code-review prompt into a `review-code` prompt plus a new `code-review` document template, and remove the legacy `review-me` document template.
- 000bdcb: Replace labels with tags system and add inline tag editing via badge dropdowns

### Patch Changes

- d9c5cd4: Add a sidebar action to create empty workspaces without starting a session and preserve workspace-only hook coverage
- ed09ec7: Add right-click resource context menus for ticket cards, workspace items, and session items using shared header action composition so default and plugin actions stay consistent with dialog, pending, and disabled behavior.
- 115d70c: Add `saveTicket` SDK plugin helper that persists a local ticket file, its attachments, and artifacts via the client, mirroring `pstdio tickets save`. Use it from plugin hooks or actions to upload ticket edits from a worktree. The bundled code-review lifecycle plugin template now calls `saveTicket` on review-ready transitions so ticket edits and generated artifacts are persisted before the review session starts.
- 2228ec9: Disable branch switching in session repo menus to prevent misleading branch state and stale workspace defaults
- 70aac27: Remove hard-coded run attempt button from the workspace header.
- 554e738: Fix wrong LLM being used on submit when the agent browser auto-picks a model after an agent switch
- 115d70c: Fix bundled agent skill docs: replace references to the non-existent `pstdio hooks` CLI with the real `pstdio plugins` command group, drop the fictional shell-hook runtime in favor of SDK plugin guidance, rename `write-pstdio-hook` → `create-pstdio-plugin` and extend it to cover both hooks and actions, and clean up the CLI reference (remove `projects startup-script`, `workspaces startup-log`, `docs init`, `workspaces delete --force`; add `agents install-plugins` and the full set of `tickets` subcommands).
- ab2c414: Keep OpenCode follow-up sessions in progress until the assistant response appears.
- beaa04e: Fix CI hangs from scheduled plugin startup during tests.
- 54f69cb: Fix the dashboard shortcut help menu and keyboard shortcut panel behavior
- ab3b73c: Fallback stale sync reconnects to a full init payload so dashboard ticket data stays complete after inactivity.
- e6de23c: Display OpenCode API errors (e.g. server overloaded) in the conversation and mark the session as failed.
- 7b61d53: Stop persisting ticket status in local ticket frontmatter.
- d9c5cd4: Hide the agent selector in create-workspace dialogs while keeping it available for run-attempt flows.
- e9ac4d5: Align diff drawer ordering with file tree sorting
- ab2c414: Support linking an existing worktree when creating a workspace from the CLI.
- 582bcae: Tune rich text spacing across the editor and blog
- c12f747: Fix runCommand to inherit runtime process.env updates when no env option is passed, so plugins picking up PATH mutations see them.
- 59f53b4: Move agent setup from onboarding into project creation with a second agent-selection step and block new project creation when no installed agents are available.
- 808e50b: Fix Claude Code tool timeline rendering so existing tool renderers resolve reliably and Edit and TodoWrite render with structured output.
- 948be5a: Fix ticket workspace grouping columns and trim default display fields.
- d0abed3: Fix markdown editors so nested list items render correctly from markdown and can be indented with Tab.
- 54f69cb: Add a centralized dashboard shortcut registry with project-level handlers, shortcut help, and shared menu shortcut labels
- 95e20be: Fix markdown bubble menu visibility so it only appears for non-collapsed text range selections.

## 0.7.0

_2026-04-17_

### Minor Changes

- 013310f: Fix OpenCode session timeout and restart recovery: separate provider-managed lifecycle from activity-managed lifecycle and add disconnected session status
- b01f555: Show plugin actions in ticket, session, and workspace headers.

### Patch Changes

- b01f555: Set selected text in dark mode to use `fg.inverted` for better contrast on accent highlights.
- b01f555: Refresh the orange theme palette for clearer warning states.
- 36cbefa: Add durable activity-events database schema and query service with cursor pagination.
- f95b332: Strip non-letter characters from project shorthands
- e100c9b: Add built-in workspace archive/delete actions with API-backed mutations and delete confirmation.
- b01f555: Fix legacy plugin ticket actions and cover required action params in e2e.
- 48e08db: Show the tickets list header as a breadcrumb with the shared Tickets icon label.
- e242254: Deprecate the post-hook queue: `postAttemptStatusChange` now fires immediately on transition instead of being deferred until the session reaches a terminal state.
- b1e3fda: Add empty placeholder in ticket sidebar when workspace list is empty.
- b01f555: Use the shared primary button style for dashboard call-to-action buttons.
- b01f555: Restore semantic sidebar icon colors for session status rows.
- 3dd7a83: Fix attempt creation so the worktree starts from the freshest commit on the chosen branch and the branch sent in the request matches what the branch selector displays.
- c9a2e69: Resolve plugin action targets by shorthand so `ctx.target` is populated when a ticket or workspace shorthand is passed as `target_id`.
- c9a2e69: Fix `pstdio tickets save` failing with opaque `[object Object]` errors when the ticket had a `blocked_reason` frontmatter field, and surface zod validation errors in the SDK client instead of stringifying them.
- c9a2e69: Recover stale OpenCode sessions and reconnect dropped session streams.
- b01f555: Hide the attached session panel workspace hub while viewing workspace routes.
- e11371e: Add deferred workspace-scoped session drafts from the ticket sidebar sessions section.
- b01f555: Add a bundled workspace plugin action to open the workspace worktree in VS Code.
- b01f555: Extract reusable bubble and attached panel shells into @pstdio/ui and keep the attached panel mounted across layout-story navigation.
- e242254: Improve shared searchable menus for parent-child list switching and clearer browser headers.
- f95b332: Persist new ticket modal content across dashboard refreshes.
- 2fd38e9: Hide the session workspace hub in bubble view while on workspace routes.
- 3a77d88: Support multi-file bundled skills end-to-end across install paths, API responses, and dashboard skill viewing.
- 62d3854: Highlight both the workspace and its active session in the ticket sidebar
- e242254: Use the compact menu item styling for the session selector footer.
- b01f555: Add `pstdio plugins list` and `pstdio plugins register` commands.
- 3dd7a83: Allow dashboard actions to run independently while other actions are in flight.
- 62d3854: Auto-select and persist workspace session selection in ticket workspace navigation
- b01f555: Preserve the current session panel layout when switching sessions from ticket and workspace navigation.
- f21a710: Improve workspace diff loading, file navigation, and sidebar planning navigation cues
- c9a2e69: Source OpenCode turn liveness from server polling instead of the POST /message HTTP lifetime, so long-running turns no longer get marked disconnected when the POST request times out.
- c9a2e69: Fix bare URLs rendering as clickable links in rich messages.
- e242254: Clarify the default code review template structure and review criteria.
- 8678885: Reuse the shared file list panel for workspace checks so artifacts get the same tree/search/view-mode controls as the diff view.
- 8678885: Add workspace Changes/Checks tabs with DB-backed artifact persistence and refresh behavior.
- 1bd5113: Improve ticket and workspace breadcrumbs with ticket titles and short attempt labels
- a4b7665: Remove the "Open in VS Code" action from the bundled workspace-actions plugin template.
- c9a2e69: Show workspace diff regardless of session status — previously the diff panel was hidden until the workspace's latest attempt session reached a settled state.
- 3a77d88: Render the project settings skill viewer with a file tree (icons + folders) and move the skill title and description above the editor so they align with its width. On startup, also auto-sync existing project skills that still hold a single SKILL.md file with the latest bundled multi-file skill (when the SKILL.md content is unchanged), and reinstall them to repos.
- 013310f: Reattach orphaned OpenCode sessions on server restart instead of marking them disconnected
- 3dd7a83: Fix local checkout CLI startup when `pstdio` is launched outside the repo root.
- b01f555: Make attached session panels resizable in the dashboard and shared UI shell.
- fb19526: Open selected sessions when the panel is closed while preserving attached mode
- 2eaa0b3: Replace ticket workspace/session indicators with a unified workspace badge, including attempt-status tooltip support and sidebar/board integration.
- 3dd7a83: Fix local workspace docker runs and improve long error toasts.
- b01f555: Add a workspace diff-panel empty state when no file changes are available.
- b01f555: Adjust dark active background color to better match the shared theme.
- b01f555: Move the version entry from the shared sidebar project menu into the dashboard Help menu.

## 0.6.1

_2026-04-06_

### Patch Changes

- 42c9d33: Fix starter plugin backfill for linked repos.
- 42c9d33: Fix packaged pstdio plugin loading for project TypeScript plugins.
- 42c9d33: Use package version instead of PSTDIO_VERSION.

## 0.6.0

_2026-04-06_

### Minor Changes

- 1d384f8: Add getAttemptsForTicket helper for plugin ticket attempts lookup.
- 1d384f8: Split SDK ticket attempt helpers into session-backed createAttempt and workspace-only createWorkspace.

### Patch Changes

- 1d384f8: Rename SDK hooks to pre/post naming and document the updated SDK hook cookbook.
- 1d384f8: Add a `createSession` plugin helper that automatically injects `project_id` from plugin context.
- 1d384f8: Make session hook contexts expose `ticket` and `workspace` as full objects when a workspace is linked.
- 1d384f8: Add a workspacesForTicket plugin helper for ticket-scoped workspace lookups.
- 1d384f8: Move `renderPrompt` off the SDK root export and keep it available from `@pstdio/sdk/prompts`.
- 1d384f8: Publish the SDK from built dist artifacts instead of raw source.
- 1d384f8: Surface rich ticket and workspace hook objects.
- 1d384f8: Stabilize attempt session hooks until linked worktree setup completes.
- 1d384f8: Keep plugin-backed API routes working when `.pstdio` SDK installation is unavailable.
- 1d384f8: Expose ticket/workspace objects in session hook contexts.
- 1d384f8: Add a plugin follow-up helper and fix review lifecycle session routing.
- 1d384f8: Include ticket status_name in session hook ticket context and SDK typing.
- 1d384f8: Use wildcard workspace manifest copies in Docker builds to avoid hand-maintained package lists.
- 1d384f8: Consolidate plugin runtime boundaries: introduce pstdio-api-contracts for shared API types, make SDK and API consume contracts, move hook dispatch into pstdio-plugins/hooks, delete pstdio-hooks
- 1d384f8: Restore documented default pstdio plugin templates
- 1d384f8: Keep SDK root imports scoped to shared client and types.
- 1d384f8: Rename bundled plugin templates from .ts to .ts.txt to avoid TypeScript tooling interference.
- 1d384f8: Add SDK plugin helpers for common CLI workflows and expose missing ticket/workspace status helper endpoints.
- 1d384f8: Narrow plugin action `ctx.target` by `targetType` discriminant — no cast needed.
- 1d384f8: Align TypeScript dependency ranges to ^5.9.3 across workspace packages.
- 1d384f8: Backfill missing starter plugins when reopening linked repos.
- 1d384f8: Allow runCommand to accept Bun.spawn directly.
- 1d384f8: Update setTicketStatus helper input to { ticket, status }.
- 1d384f8: Use DB-backed prompt templates for `tickets implement` instead of packaged prompt files.

## 0.5.1

_2026-04-04_

### Patch Changes

- 2af6eba: Stabilize asynchronous hook tests by polling for hook outputs instead of relying on fixed sleeps

## 0.5.0

_2026-04-03_

### Minor Changes

- 00001f2: Add --template and --var flags to sessions create and follow-up commands
- 00001f2: Add attempt-status hooks: blocking pre-hooks that gate status transitions and deferred post-hooks that fire after session completion
- 00001f2: Add shared pino-based runtime logging with configurable JSONL targets across CLI, API, and hooks.

### Patch Changes

- 3e8d1b7: Add API service layer to centralize state-transition orchestration (DB update + EventBus emit + hook firing) for sessions, tickets, and workspaces
- 3e8d1b7: Use the configured default agent for sessions created without --agent.
- 00001f2: Include workspace ticket in attempt-status hook payloads.
- ce8bf76: Refine bundled pstdio skills: remove stale review references, clarify status handling, and split CLI guidance into references.
- ce8bf76: Fix packaged project setup.
- 3e8d1b7: Add structured Hono request logging middleware for API routes.
- 00001f2: Surface pre-hook rejection output when setting workspace attempt status.
- 00001f2: Archive ticket-linked workspaces and sessions together.
- 00001f2: Fix hook logging to recreate the hooks logger when log destination env settings change in-process.
- ce8bf76: Ensure API-managed hooks stay executable and run consistently across all session status-transition paths.
- 00001f2: Add `workspaces list-statuses` and point `workspaces set-status --help` to it.
- 00001f2: Fire post attempt-status hooks immediately when no session id is provided.
- 00001f2: Propagate `original_session_id` into attempt-status hook payloads for session-driven status updates.
- 00001f2: Fix Claude follow-up hangs and reset session timeouts on stream activity.
- 00001f2: Fix Claude follow-up message ordering in the dashboard stream and add provider E2E regression coverage.
- 3e8d1b7: Rename ticket worktree cleanup commands to `tickets worktrees` and add `list` plus `remove-all` subcommands.
- 5684e88: Move `pstdio-logging` to devDependencies so changeset versioning remains valid.
- 00001f2: Fall back to PSTDIO_SESSION_ID in workspaces set-status.
- 00001f2: Fix worktree creation failing when prunable (stale) worktree entries exist
- ce8bf76: Include workspace attempt statuses in session hook payloads so post-session-success can react to review-ready and blocked states.

## 0.4.0

_2026-03-27_

### Minor Changes

- 16dc458: Add `tickets clean-worktrees` CLI command and `post-ticket-archive` hook template to remove worktrees on ticket archive.
- 277d7c9: Replace workspace.session_id with workspace_sessions join table to support multiple sessions per workspace

### Patch Changes

- 8eaf4ac: Add docs initialization guidance to the bundled documentation skill.
- 8eaf4ac: Add a hooks create command and document all supported hook types.
- 8eaf4ac: Fix validate failures in ticket attempts and session chat flows
- 277d7c9: Persist blocked_reason frontmatter and mark saved tickets as non-draft
- 8eaf4ac: Add version metadata to bundled skill templates.
- 16dc458: Fix missing workspace setup translations in the session workspace hub.
- 8eaf4ac: Document hook creation in the bundled pstdio skill template.
- 16dc458: Restore chat input top corners when the workspace hub is hidden
- 8eaf4ac: Create the default post-worktree-create hook when new projects register a repo.
- 277d7c9: Persist parent_id frontmatter when saving tickets
- 47b5f7a: Keep ticket cards within kanban column bounds by wrapping long unbroken title strings and add Storybook coverage for URL-like tokens.
- 8eaf4ac: Add a shared searchable menu for hooks and repo branch selection.
- 277d7c9: Show parent shorthand in the ticket details panel
- 8eaf4ac: Add a token usage story for the chat message parts renderer.

## 0.3.0

_2026-03-24_

### Minor Changes

- 49e6c52: Redesign tags as typed field definitions with options (single-select/multi-select).

### Patch Changes

- 8b04ba9: Improve the documentation empty state with repo authoring guidance
- 8b04ba9: Show a workspace diff hub above session chat inputs for workspace-backed sessions.
- abadf39: Replace read-only Monaco diff surfaces with git-diff-view and add adapter coverage tests.
- 8b04ba9: Keep the first session message visible while a new session starts streaming.
- 8b04ba9: Make project navigation open tickets by default
- 8b04ba9: Fix workspace diff CPU spike: only fetch diffs for settled attempts on kanban, add lightweight diff-summary endpoint, refresh diffs on edit actions in workspace page. **Breaking:** `resolveBase` now prefers the reflog fork point over merge-base, so diffs reflect the actual branch creation point rather than moving with the default branch.
- 8b04ba9: Keep ticket attachment lists in sync after saves and show icons in the ticket sidebar.
- 8b04ba9: Keep session streams alive with heartbeat events and raise Bun idle timeout to 20 seconds.
- 8b04ba9: Add repositories panel to project settings with remove support
- 8b04ba9: Prevent chat repo controls from wrapping
- 0a1f61d: Sort tickets in kanban columns by `created_at` in the default manual ordering.
- 8b04ba9: Replace the session chat empty state with a reusable chat skeleton and unavailable-session fallback.
- 8b04ba9: Use dashboard translations in session chat stories.

## 0.2.1

_2026-03-22_

### Patch Changes

- 403da88: Resolve stale in_progress session status to completed when process handle is lost.
- 205cf2d: Add a Skills section in project settings so users can browse installed skills and read their content in the dashboard.
- 05705ba: Remove the backend connection indicator dot from the dashboard layout.
- 403da88: Fix server startup blocking by making orphaned session resolution non-blocking
- 6e577b6: Add template-aware docs rendering so changelog docs entries use the changelog UI.
- 14b174f: Reshape global settings into a sidebar Agents panel and support manual agent setup with executable paths.
- 05705ba: Use ScrollArea for rich-text content editable scrolling.

## 0.2.0

_2026-03-20_

### Minor Changes

- 7289bdd: Add worktree lifecycle hooks system. Define shell scripts in `.pstdio/hooks/<hook-name>` to run automatically during create, commit, merge, rebase, and remove events. Replaces startup_script with post-create hook.

### Patch Changes

- b3e224d: Recover from incomplete embedded migration extraction
- 7289bdd: Improve chat message spacing and add scroll-area handling for rich messages and chat input.
- c88802f: Add a configurable TicketsWorkspace with persisted display settings, filtering controls, and ticket grouping utilities.
- 7289bdd: Align packaged runtime smoke expectations with the current bundled template seed set.
- d245e21: guard template type updates and fallback invalid settings template routes

## 0.1.7

_2026-03-19_

### Patch Changes

- f711a25: Improve dashboard tab titles for deep project and template settings views.
- 15bf046: Enable ticket details to select, edit, and autosave attached ticket files with URL-synced file selection.
- 20c6787: Sync local ticket file frontmatter when updating ticket status via CLI.

## 0.1.6

_2026-03-17_

### Patch Changes

- 1b823eb: Allow creating project templates with empty content from dashboard settings and cover the flow with a UI e2e regression test.
- d925ee7: Update dashboard page titles to reflect the active project view.
- 79285d3: Add startup script save/pull workflows and settings editor
- 79285d3: Run startup scripts in backend workspace creation for CLI, dashboard, and API flows.
- cad7cc9: Persist unsent chat drafts per session and cap composer height in the sessions chat panel.
- a62b18b: Auto-start ticket refinement sessions from the tickets board when a create action uses a ticket template.
- de3bae4: Keep the new-session chat editor stable while typing and add a sessions e2e regression test that verifies focus is retained across consecutive keystrokes.
- 06ebefb: Remove linked git worktrees when workspaces are deleted or archived.

## 0.1.5

_2026-03-15_

### Patch Changes

- 10d3b38: Update Discord links to the current community invite URL.
- 6ac92d7: Fix untracked file diff stats so new files show correct addition counts.
- 6ac92d7: Fix sync stream race condition that could drop session status updates during SSE bootstrap
- 10d3b38: Generate the pstdio package README from the root README during publish.
- a3cfc65: Add router-agnostic SidebarNext and SidebarTree components with persisted zustand state and story-driven behavior coverage.

## 0.1.4

_2026-03-15_

### Patch Changes

- 07e2570: Fix project creation flow and sync delete handling in dashboard.
- 186ce1e: Show model and repo selectors in workspace conversation chat.
- 186ce1e: Fix dashboard ticket card session indicator to use session lifecycle status.
- 370ca01: Fix packaged project creation seeding in compiled binaries

## 0.1.3

_2026-03-13_

### Patch Changes

- 9f1143f: Fix dashboard serving wrong content-type for root path, skip duplicate GitHub releases, fix version script formatting and lock file sync

## 0.1.2

_2026-03-13_

### Patch Changes

- 9e42007: Fix npm entrypoint failing under Node.js due to require() in ESM scope by renaming bin/pstdio.js to bin/pstdio.cjs

## 0.1.1

_2026-03-13_

### Patch Changes

- 08be990: Add optimistic follow-up messaging and keep chat input focused after send.
- a853ae3: Hide archived sessions in the sessions panel and hide the session bubble on sessions routes.
- a853ae3: Prevent PGlite corruption by rejecting concurrent DB opens and closing on startup failures.
- a853ae3: Hide draft tickets from the dashboard tickets panel list and board views.
- a853ae3: Inject the CLI version from package metadata so compiled binaries report the correct version.
- 08be990: Open the session bubble for implement and refine ticket submits.
- 08be990: Switch ticket local directories to shorthand-only paths and automatically normalize legacy slugged folders.
- 08be990: Improve session UX by returning Open in bubble to the last non-sessions page and exporting full conversation JSON.
- a853ae3: Fix session bubble rendering, musl binary resolution, and release version sync ordering.
- a853ae3: Ensure tickets write always sets draft: true in local frontmatter.
- a853ae3: Handle session stream `/messages` full-array add/replace patches in the dashboard chat reducer.
- 08be990: Skip empty session message parts when storing and rendering.
- 08be990: Show ticket board card session indicators and workspace diff badges with direct open actions.
- a853ae3: Trim bearer tokens before API authentication checks.

## 0.1.0

_2026-03-11_

### Minor Changes

- 5134866: Initial release

### Patch Changes

- 35b773f: Replace the bundled legacy requirements template with a merged `prd` template and update docs and skills to scaffold requirements docs with `prd`.

  Add a bundled `lessons-learned` postmortem template and document it across pstdio skills and template docs.
