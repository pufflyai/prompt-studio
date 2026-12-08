# @pstdio/workbench

## 0.51.0

_2026-12-08_

### Minor Changes

- 3aec455: Open projects and workbench tabs in separate desktop windows.

### Patch Changes

- 2b4e41d: Keep loading board tickets after Archive all cannot be confirmed. A failed read after the archive no longer stops the board from loading the rest of its tickets until the window is reloaded.
- 15526bb: Restore document focus after command navigation and keep context menus usable after closing a dialog.
- c2384ff: Allow retained extension webviews to finish loading in the background when navigating to another page.
- 7ff7345: Show each submitted Claude goal once when opening its conversation.

## 0.50.1

_2026-12-03_

### Patch Changes

- 18ce18f: Align native page and tab header controls to the trailing edge.
- 02f468e: Center short tab labels and Markdown checklist checkboxes; Shift+Enter in a Markdown list item continues in a plain paragraph after the list, and items indented with Tab save nested under their parent. Activity: Enter sends and Shift+Enter starts a new line, replies open from a Reply button in a popover, placeholders start at the left edge, and comments from this device show an avatar.
- 607bfc4: Reconnect webviews after their viewer reopens and add a language picker under Appearance.
- b27556e: Open conversations keep updating after their live connection drops. The conversation reconnects by itself with backoff, whether its watch ended, failed or stalled, and any connection error clears as soon as updates arrive again. Nobody has to press Retry.
- 982f0d9: Add Copy link to Sidenav action menus for pages and web links.
- ff68389: Empty panels offer Open session (and Open note) to search existing items and open one in that panel.
- 06966e0: Label the chat interrupt button consistently across conversations.
- ff68389: Overlays can leave their title header and close button to the view, so the project switcher opens without a Projects heading.
- 445347b: Customize direct keyboard shortcuts in Settings and restore individual defaults.
- 9661489: Show a static Cloud sync indicator, reopen closed tabs from their panel, and group the Planner timeline by ordinary ticket tags while keeping milestone settings. Conversation errors fill the message width and remain visible without a dismiss action.
- ff68389: Rename dialogs confirm with Rename instead of Run, and the system notice icon matches other status bar icons.
- 8b6851e: Respect saved placement for extension navigation items in nested sidebars.
- 32288f8: Keep the workbench open when a navigation row briefly remains visible after its destination page is removed. The row keeps its available actions.
- ff68389: Right-clicking a Sidenav row shows that row's actions, Hide, and Open in side panel instead of the Sidenav background menu.
- 9810508: Let status-bar widgets and their popovers follow the active mode, page, and content view through the optional `statusBarContext` host prop.
- 1f1f959: Show the page breadcrumb above a separate tab tray on tabbed pages.

  Allow a page to keep Main limited to its declared static tabs.

- 1df3089: Open tool-heavy sessions without rendering off-screen reasoning and tool calls.

## 0.50.0

_2026-11-30_

### Patch Changes

- 5011c17: Update note checkboxes immediately, use Enter to toggle a focused checkbox, and hide floating Side Panel resize handles during snap drags. Allow a standalone resource page to reuse its viewer when switching resources.
- fbb8d7c: Keep the accepted native command result visible when a conversation refresh overlaps submission.
- 8aeb288: Keep the session composer editable while a message sends so you can draft the next one immediately.

  Make web URLs in alert titles and messages clickable.

- af86656: Avoid forcing layout while mounting overflow tooltips so newly opened views can start loading sooner.

  Avoid reading unused inherited indentation while clearing zero indentation in the host Markdown editor.

  Apply region focus requests before replacing mounted content while preserving keyboard mode, focused child editors and complete focus context.

- 91d0798: Focus newly opened Markdown documents so you can start typing as soon as they are ready.
- 86c7f30: Pin sessions by dragging them to Pinned in the sidebar.
- d3ba75f: Keep updates from independent chat tools visible when an action changes composer controls.
- 2796cc2: Reconnect Markdown editors after a closed text session and show readable errors while preserving unsaved edits.
- 26ad591: Refresh the affected sidebar contribution once after a command announces a change.

## 0.49.0

_2026-11-29_

### Minor Changes

- 4ce70b9: Sign in to Prompt Studio Cloud with a personal Microsoft account or a work or school account using the SDK or CLI.
- 43f79ed: Create a team and sync its first project across your computers.
- bb732e9: Add outcome-aware device saves and live resource actions in native document menus.
- 1c8b09a: Expose scoped Markdown plugins and selection toolbar slots, preserve captured editor context for contributed commands, and let Activity own a minimal anchored comment input and independent inline thread replies. Add a native unsent session draft action that preserves existing browser draft isolation.
- bce3bc0: Move the Side Panel with consistent drop feedback or free positioning, resize from the available top corners for its alignment, and choose the bubble visibility and default panel in Appearance settings. Move the complete Bottom panel into a closed Side Panel while preserving both trays and their drafts.
- 1c8b09a: Keep Sidenav level navigation independent of Main content, hide redundant resource menus, and improve floating Activity sizing, scrolling, tooltips and first-launch attached Side presentation.
- 9867397: Keep one unsent draft per conversation, without restore prompts. The draft survives switching conversations, reloading and, in the desktop app, restarting. A failed send puts its text back in the box.

  Native chat no longer synchronizes or recovers saved drafts. Failure-input delivery through `recoverDraft` remains supported; `draftClientId` routes it only to the invoking native owner. `ChatDraft.recovered`, `browserDraft.acknowledgeRecovery`, `legacySessionDraft` are removed. Declare `browserDraft: {}` to let the host keep the draft. Extensions that still declare `legacySessionDraft` or `acknowledgeRecovery` keep loading; those fields are ignored.

- 47960a3: Keep view controls and resource menus with their live page or tab, support movable menu headers and bottom menu presets, and align web app headers with desktop. Add the public header-view contract and TextPen icon for extension consumers.
- 6d70a09: Navigate conversation turns and identify attributed messages by sender.
- 026e2e3: Show settings, notification changes, resource changes, and collection edits immediately across views. Keep failed and uncertain drafts available through System activity.
- 1c8b09a: Expose live workbench context to agents, preview resource links beside their source, add Markdown Find and passage discussions, manage nested navigation visibility with eye buttons, preserve navigation fonts, open selected conversations at the latest message, and recover compatible extension upgrades without losing local files.

  Tell extension settings editors when Reset discards their pending changes so inline fields can clear their drafts.

### Patch Changes

- f7e08bd: Load a fresh canvas preview when returning after leaving during loading.
- 0ea67fc: Close Planner's delete confirmation immediately while the ticket removal saves.
- 12035b1: Keep command palette resource searches active while views refresh.
- d51d8c5: Let native chat providers opt into browser-local drafts through additive extension API 0.5.1 while preserving existing provider-managed persistence. Acknowledge recovered input only after every body is saved in durable browser storage.
- fa48258: Preserve conversation transcripts when drafts are saved, restore clipped breadcrumb tooltips, bound floating tree menus, and close completed action dialogs before navigating away.
- 902f5eb: Dismiss any item in System activity and use the Recover changes command to find dismissed recovery details.
- a43ebcf: Offer downloaded desktop updates through a movable status-bar widget and confirm before installing and reopening Prompt Studio.
- 0ea67fc: Keep clipped Kanban cards whole when dragging and wait for earlier moves before running a column action.
- 34eaf29: Show extension upgrade conflicts in an error popover with Resolve and offer local, published, or agent-assisted resolution.
  Only offer Upgrade all when multiple updates can run, excluding paused and active upgrades.
- 0ea67fc: Keep Planner moves, column counts and ticket deletion optimistic. Load the first board page independently of filter counts and preserve loaded pages when switching between board and list.

  Show skeleton rows during list pagination, inside groups with unloaded items.

- 0ea67fc: Keep optimistic Kanban changes visible across navigation and show whole-view totals in paged filter pickers.
- 29f5248: Remove, move and edit queued messages without waiting. Changes show at once, run in order, and no longer lock the queue or show "Updating the queue…". Approvals and Stop no longer show a progress line either.
- 328fb5d: Switch between open session tabs without rebuilding their conversations; return to the latest reply only when something new arrived.
- 2c01704: Open shortcut-created tickets after the current page refreshes, keep the exact title draft after a rejected rename, and show native command refusals beside the retained input.
- 8707810: Open a linked resource in only one panel by comparing its declared owner and project before its tool has confirmed the link. Preserve saved tabs and keep resources from different owners, projects, and documents distinct.

  Keep the live viewer and its follower panels mounted when the owner refreshes a pasted link's title and metadata.

  Preserve each codec-defined revision and retained follower when reopening links or restoring a project.

- 1c8b09a: Hide placeholder avatars for local users in chat and Activity while preserving named participants and action icons.
- d7bb3ed: Show the animated Prompt Studio logo while pages, panels and dialogs load, with new `LoadingState` and `LogoLoader` components; the action bar, navigation and status bar show skeletons instead.
- 0ea67fc: Keep saved Kanban moves visible when returning to a board that is still refreshing.
- 4b77de9: Make native resource actions available again after they finish.
- 4c4b384: Open newly saved tickets directly from the creation form while the board refreshes and attachments finish uploading.
- 0ea67fc: Show skeletons for Kanban pagination and pause them while cards move.
- 16b4a08: Keep board columns and status choices intact when views share or restore query results.
- 1c8b09a: Hide the status bar and its reserved space while it has no visible content. Keep notices and operation progress reachable when they appear. Honor companion menu priorities on first open while preserving a selected menu during reconciliation.
- d51d8c5: Remove the misleading notice from native chat draft recovery.
- ea3ceba: Show the first tree results when the search query changes.
- f516cb1: Restore older saved panel layouts when opening a project or the Extensions page after an upgrade.
- b546a6f: A native command that fails after it started puts its text and files back in the composer again, ahead of anything typed since. The `recoverDraft` chat stream event stays and now only returns that input; there is no restore prompt. The opaque `draftClientId` parameter routes failed input only to the invoking retained native owner, including its reconnects and authorized new-session replacement.
- b697943: Show compact sender avatars alongside message actions. Click a session avatar to open its conversation. Outline marks animate on hover and focus.
- 80fce4d: Reopen closed sessions at the latest reply and run queued follow-ups in the order shown after reordering.
- d05e67a: Show the full label in a tooltip when hovering over a clipped workbench breadcrumb.
- 0ea67fc: Keep loaded Kanban cards visible during saves and continue loading more cards as you scroll.
- 563f097: Keep the desktop responsive when opening Sessions or reconnecting a project with archived conversations.
- 9dd9fff: Dismiss popovers and tooltips when navigating away from retained views. Preserve unfinished popup fields when a retained workbench is suspended.

## 0.48.0

_2026-11-21_

### Minor Changes

- a1eb6ac: Add opt-in resource Activity with synced discussions, confirmed agent handoffs, evidence attachments, and revision-bound work outcomes.
- 2456a14: Keep collection views bounded by default with indexed queries, global summaries and resource-safe paging. Hold column-action refreshes until their writes finish, retain loaded views during reconciliation, and yield repeated background queries without delaying required reads. Batch native text metadata during bulk property saves, and reconcile unchanged extension notifications without repeatedly restarting installation.

  Support complete-record root projections and derived root conditions for record key indexes, retaining the same typed values in native and in-memory queries.

- bedb8ee: Let extensions download generated files through the host and register view-scoped actions in native resource menus, while preserving sandbox permissions and captured resource ownership.

  Allow live resource actions to supply a bounded choice group and update its selected value without cancelling an accepted callback.

  Preserve entry stylesheets in batched webview preparation so installed extensions load their icon fonts, and rebuild incompatible prepared revisions after host upgrades.

- 3b41d41: Use shorter first-party extension identities while preserving historical commands, project data, saved views and encrypted sync streams.

  Remove extension-defined global CLI shortcuts and the `globalAliases` SDK option. Use publisher-qualified commands; historical namespace migration paths remain available.

- 15029c2: Allow performance tools to highlight React renders in the current workbench window.
- 2ec885f: Support movable resource pages, destination-aware navigation and Side resource previews with one Main header.
- 7a29611: Configure an ordinary project default page and public resource openers; let tools own workspace presentation and remove the alpha presentation aliases.
- 95f860c: Let resource owners supply live icons, semantic colors, and accessible labels across Workbench.
- 324e652: Preserve project views and accepted actions across navigation, scope native observations to their active owners, and share presentation and resource metadata without restarting unrelated work. Read workspace totals in one Git comparison, retain renamed, staged and untracked changes, and stop cancelled summary reads without interrupting independent readers.
- 3b50550: Show image thumbnails in data table columns, sub-group resource lists with children nested to any depth, and add tags to tree rows.
- c795b8f: Retain readonly account, performance and preference queries across webview recreation, cancel optional read memberships independently, persist accepted preference choices in order, and support controlled diff selection and tree-row observation lifetimes.
- 1dea002: Show a dot beside sessions with new replies or requests for input since the last visit. Resource extensions can define which changes count and use the same workbench indicator.
- 92fa724: Deliver the default Terminal through an installed tool, preserving workspace selection, native PTY lifetime and legacy commands and placements.
- fa0e4af: Add native action bars with saved item order and dock-aware layout, plus compact draggable status widgets with saved alignment.

### Patch Changes

- c5ed605: Keep the reader in place when earlier Activity arrives after Retry clears the notice above the feed.
- eb9017f: Keep the desktop Main fullscreen exit button clear of native window controls.
- b8c6cc0: A board or resource list shown outside Main, such as a workspace's Session history previewed in the Side Panel, now queries its own resource instead of the page open in Main.
- 8e54d0f: Keep status popovers within the window and retain their webviews' natural size when hidden.
- 225fe6c: Show public and locally maintained extension sources, scope resource Activity to owning documents, and preserve grouped tree pagination.
- cca9b29: Keep background task lifecycle notices out of conversations, preserve OpenCode question choices and replies, and wait for harness readiness before sending an answer.
- 86bbbef: Keep sessions and navigation within reach: refresh session pins without waiting for unrelated resources, open resource and collection pages by dragging, reopen closed tabs, and preview complete shortcuts in open menus. Add project-tab settings actions, compact Cloud status, fix retained Home reads and editor toolbars, and show nonempty linked-resource groups with relationships discoverable from either end. Expose session links through a right panel menu that follows attached and floating sessions and hides when empty; keep session navigation focused on conversations and keep the Side launcher floating above Main. Deliver streaming refresh events immediately and hide empty chat attachment trays.
- e4c6d26: Type `_` and `?` in the file editor without opening Keyboard shortcuts. Keyboard shortcuts now opens with Mod+/, and direct shortcuts can no longer use keys that type text.
- 69efa88: Recover stalled Cloud sources safely and show source phases and named file transfer activity.
- cd01ece: Keep system activity available in the status bar and simplify extension install, upgrade, and switch feedback.
- 52c0bc9: Keep canceled queued messages out of chat, keep tool calls visible after steering, and show desktop startup and recovery actions in empty states.
- de66f90: Hide session workspace information when Workspaces is unavailable and refresh open conversations when tools change.
- 4c477e5: Keep open files stable when unrelated tools are prepared or sync supplies an unchanged extension configuration. Refresh only the changed tool's project and extension scope.

  Open a selected panel after its menu closes, so a new terminal receives keyboard focus without taking focus from an open menu.

- 34f00bd: Fix Home appearing in two panels when returning from Canvas after its retained view expires.
- 4a8a70a: Keep the API responsive during repeated extension reads, reduce database work for batched resource links, and defer refreshing a board while opening a newly created row.
- 378559a: Keep Files selected when a workspace document opens and restore the file-path header's bottom border.
- dc3d342: Keep completed chat rows and resolved attachments stable while replies stream.
- 78b8852: Show session and other tabless page titles in the breadcrumb only and display skill file paths in the file viewer.
- 01bceb8: Open selected collaborative documents in one admission request and support indexed alternate orders and maintained group counts for paged views.
- ccae1c5: Observe workspace files, expose Git-ignore decorations, and retain expanded tree rows while selection refreshes, and let extension commands use the host delete confirmation.
- f54b954: Allow the Side Panel to open before its extension content loads.
- a0fb3f5: Keep action errors local and dismissible, show system notices in the status bar, and represent workspace readiness in the conversation controls.
- 488b865: A page whose extension tab stops returning a label, such as a removed note kept open with its draft, keeps the title it last showed instead of an empty breadcrumb. Empty tab, indicator and menu labels fall back the same way.
- 2e36eb7: Keep typing responsive while a long chat reply streams by reusing link handlers for completed messages.
- 9f724be: Show live session status in the conversation breadcrumb.
- 09149e7: Keep custom navigation groups in the Nav Panel or subnav where they were created.
- f377f79: Links followed from a conversation in the Side Panel preview in Main, so the conversation stays visible.
- 26798fc: A tree in a page previewed in the Side Panel or Secondary panel, such as its Files menu, now reveals and selects that page's document instead of following the page open in Main. Its rows open in the same panel.
- 3539553: Hide empty system notices and use normal widget controls, simplify extension navigation, keep GitHub internal, install Terminal for Coding, and remove Activity from Notes.
- aae2818: Offer a separate Skill Browser through Coding onboarding with automatic selection, extension groups, parameter-based Info, and native workbench header controls above Settings in the footer, and narrow the settings modal with properly spaced navigation groups.
- 21494ed: Keep note editors closed while their initial presentation is replaced
- 3979b1a: Ask for tool approvals, such as running a shell command, in the same composer form as agent questions. Skip denies the request.
- a2e8cbb: Recover dropped page requests silently while retaining loaded content.

## 0.47.0

_2026-11-12_

### Minor Changes

- f917d92: Support resource-group context menus and content-sized page dialogs with shared headers and form actions.
- 2f798b7: Let extensions offer a setup view for new projects and install catalog extensions for their project with `ctx.extensions`. New projects enable only the configured defaults.
- e92609e: Keep loaded tools and project state stable with scoped queries, shared editing and precise refresh lifetimes.
- 7516ff7: Let extensions display grouped resource lists with nested children and shared saved views.
- 29f08d1: Let extensions declare native conversations with immediate composers and scoped data, draft, and action bindings.
- e68fb45: Let extensions use public dashboard commands for conversations, tools, setup recovery, and recently opened resources, with exact update-time conversation queries.
- 0edb970: Share declared Markdown sources live across devices with durable offline edits and transient cursors.
- 93298a9: Terminal panels keep running when their workbench closes, such as after closing a desktop project tab or reloading the page, and reopening the panel resumes the same shell with its recent output. Workbench terminal openers receive the panel's binding key, and disposing a workbench detaches sessions whose adapter implements `detach`.
- 403ed4c: Let installed extensions offer native terminal views with scoped workspace admission and presentation-owned PTY cleanup.
- a44375d: Retain finite command query results across recreated webviews with scoped freshness, bounded retention and shared cancellation ownership.
- 7552937: Signing out of Cloud now ends sync on the device, and a device that returns after signing out or going offline never overrides changes made on devices that stayed in sync. Unsent saves stay bounded, large returns wait for review, and `account.projectSyncStatus` reports changes held or replaced, with `account.resolveReturnedChanges` to apply, discard or dismiss them. `pst projects returned-changes <project> [apply|discard|dismiss]` lists and resolves them from the command line. Breaking: devices on earlier releases cannot read saves from this release. Such a device stops receiving a project's changes at the first new save, retrying it on every sync, until it updates. Update every device of an account together.
- 3658216: Add inline sparkline and bar-chart table cells with saved row-height choices.
- 39796d3: Let extensions browse workspace files, rename workspaces, review changes, read device capacity and retain native file, tree and terminal interactions through scoped host services.
- ce1af65: Load tree sections and child collections automatically while scrolling through bounded cursor pages.
- 121c013: Let extensions present single-view pages in host modals with scoped resources and parameters while preserving the current page. Numeric controls can follow an enabling boolean control without losing their value.

### Patch Changes

- be09ff4: Keep shared editor refreshes current when another unchanged view requests a save.
- 8184397: Persist completed layouts once per transition while retaining every project scope.
- 8184397: Preserve appearance data and avoid redundant Cloud sync and panel work during project changes.
- 5c3b786: Allow extension commands to copy text results in the dashboard while preserving the browser's user gesture.
- 8184397: Load collection renderers and the terminal engine when their views open.
- 69a70df: Use public text sessions for legacy Markdown and retain correct editor presence across delayed lifecycle replies. Retain native and installed recovery views through resource removal and allow explicit closure after the person has recovered their text.

  Stop cancelled Cloud transports locally while draining their admitted synchronization work.

  Preserve each retained Markdown view’s scroll and private recovery while releasing its previous public session before a successor opens.

- 34a56a5: Preserve the underlying connection failure when a large chat update is interrupted, without replacing newer errors or losing conversation history.
- be79dba: Create notes immediately from the command palette and respect bound palette arguments.
- 70f26ed: Open and leave Sessions faster: tree rows whose data did not change no longer render again while the sidenav loads, and each row starts its context menu only when you first open it.
- 6df39fc: Open Tickets and other kanban pages faster: returning to an unchanged board no longer re-renders every card, and an open command palette updates when extension results change.
- 094a099: Keep nested navigation's back button in a separate fixed group above the scrolling content.
- d02b393: Pin React and React DOM dependencies and peer dependencies to exactly 19.2.4.
- 8cf242e: Focus new-session chat inputs, show session skeletons during mount, narrow chat content, match user messages to workspace rounding, improve workspace and command-menu controls, and prevent sent-message entrance animations from replaying.
- 26e2df1: Keep file actions bound to the selected document while tree data refreshes.
- b118f4b: Keep workbench interactions responsive as saved preferences grow.
- 8184397: Load the requested Markdown editor while its document opens.
- 9f47beb: Keep document errors and recovery notices in a sticky footer without moving the editor's first line.
- bc02ae4: Allow paged tables and boards to request up to 500 rows per page, expose `initialPageSize` for paged boards, and keep kanban columns and lists fully mounted below 50 entries.
- c3a5eb3: Keep status details loaded after closing so they reopen without restarting their views.
- 9f1605d: Close menus and popovers when their trigger is clicked again, including Auto Build activity, tab context menus, and controls with custom IDs.
- ea8ca3f: Clarify command palette names and groups, fill missing icons, and show assigned shortcut sequences.

  Raise the compiled core binary limit to 280 MB.

- d55065f: Keep the navigation header inside Main and preserve embedded views when panels change sides.
- 29f08d1: Keep failed message forks beside their Fork control without duplicating the error as a conversation Retry footer.
- 29f08d1: Preserve native chat queue settings, session forks, optional working folders, remote device controls, authentication channels, workspace links and durable legacy draft transfer for independently installed Sessions views. Keep dependent command pickers open, focused and keyboard-accessible while their options refresh, and apply command destination-page hints only to their captured Main viewer. Preserve live, virtualized resource-argument search with accessible status and captured command context. Send large native chat events as bounded stream frames and publish them atomically without interrupting visible history or newer local work. Recover unacknowledged native drafts after immediate reload and preserve newer work across owner replacement.

  Expose the existing pure session message patch reducer through the SDK so backend native-chat providers can omit UI runtime dependencies, preserving the UI export and prompt animation identity.

- 29f08d1: Restore compact native chat model and inline parameter controls using shared UI components, retain empty conversation guidance, and suppress unavailable-harness feedback while draft selection is still initializing.
- 29f08d1: Keep resolved native session controls when typing starts before draft hydration finishes.
- 29f08d1: Keep accepted native chat input in prompt history while its queue receipt awaits canonical delivery.
- 29f08d1: Add an optional native chat workspace hub binding for existing workspace/device selection, setup status and diff information. Reuse compact workspace menus, retain existing-session-only opening and keep global workspace creation separate. Resolve harness selection icons from their exact installed extension source and make attachment upload an accessible Paperclip action. Use messages-circle for Sessions extension/collection identity and message-circle for individual sessions and the bubble.

  Keep native authentication setup exclusive with empty content while preserving history and quiet discovery. Retain message-level fork explanations for unsupported local harnesses.

- 8de4621: Dismiss closed dialogs after their exit animations finish, including when WebKit misses an animation event.
- afd5581: Organize the Canvas catalog by purpose and consolidate navigable examples into fewer frames; make in-frame navigation the default for Canvas authoring.
- f26039d: Restore focused title editing, reliable retained notes, bounded presence avatars, Cloud connection and preparation feedback, pending conversations, and native menus that preserve drafts across floating and attached presentation.
- 8184397: Resolve each shortcut profile from one settings snapshot and share unchanged iframe shortcut profiles.
- 868cbd7: Keep extension tools available without reloading their catalog after read-only commands. Catalog changes still refresh through their declared events.

  Show desktop recovery promptly when the window is not focused.

  Preserve resource shorthands during navigation so retained ticket trees reuse their reads.

- 2f798b7: Keep project setup overlays transient across reloads and open them only after an enabled setup contribution is known.
- 6f5315d: Open notes without reloading the project sidebar on each selection, while preserving resource-dependent document navigation updates. Show a document skeleton while notes and ticket documents load.

  Keep the live note editor open when its title changes, without re-reading the document.

- e03b165: Reconnect ticket text editing when its viewer reopens after navigation.
- 121c013: Keep retained tool visibility in sync when navigating between pages.
- 8184397: Reuse page ordering during navigation while preserving independent page lists and registration updates.

  Avoid recursively serializing unrelated shortcut arguments while resolving direct command hints.

  Update shortcut hint components only when the displayed hint changes, while observing current command availability and shortcut preferences.

  Skip numbered tab geometry and geometry-driven hint updates while shortcut mode and preview are hidden.

- 8184397: Keep clean shared editor saves from invalidating another view's refresh.
- 96415ed: Keep forking beside individual messages rather than in the session dropdown, and allow the generic Side-panel bubble to open without the Sessions provider.

  Preserve Main command-palette session status colors and offer local message forks without preemptive harness capability gating; drafts and remote sessions do not expose fork.

  Apply installed navigation trees' default node expansion using provider-scoped IDs, while preserving later user collapse choices.

- cd4d565: Keep concurrent shared-editor refreshes responsive when content is unchanged.
- 39796d3: Expose reusable command form fields and dynamic options through the public UI package so extensions can render provider forms without depending on Workbench. Preserve Workbench's contextual defaults and field renderer API. Keep the selected panel open when a webview updates its page parameters. Preserve the acted-on resource's owner during shared mutation confirmation, and reveal new inline inputs in long trees.

  Keep sidebar drag targets inside their visible scroll viewport so virtualized rows cannot intercept moves into an empty header or footer.

  Load complete lazy folder contents after optimistic moves and retain expanded branches when a provider snapshot refreshes.

  Keep queued tree move previews on one provider snapshot, and report completion of startup extension registration.

- 7412f68: Keep parent navigation items selected while their child pages are open.
- c57865f: Keep failed native command input in the composer after unchanged draft updates.
- 5022989: Keep document saving silent, ticket properties compact, and long dropdown values contained; hide empty review links.
- c3a5eb3: Prepare status details before the first click, preserve their state, and pause hidden views through shared presentation visibility.
- 6e9fa27: Paged tables and boards keep loading the next page when the data changed after the previous page, for example through sync, instead of showing "Query revision is stale".
- 3116677: Restore error alerts with copy and retry controls in native conversations.
- a2ee01c: Respect header and footer placement across navigation levels and align extension list status tags with location last.
- c7a8149: Unify settings layouts, keep save and reset actions in the header, and protect unsaved settings when navigating or closing. Align Planner status and tag editors, group workflow and automation settings, and show visible loading skeletons.
- 671e777: Provide a shared icon and title header for popovers and use it for System errors.
- 8184397: Keep Markdown editor dependencies out of workbench startup until a document opens.
- f7289ac: Recover overflowing conversation observations automatically without showing internal errors or losing history and drafts.
- 8184397: Avoid starting unopened status views and redundant relay reads during project recovery.

## 0.46.0

_2026-10-31_

### Minor Changes

- 1d59445: Show closable tabs, page-scoped headers, compact tab cards with explicit creation actions, freely movable and pinnable tabs, and collection tab restoration across navigation.
- 856afcf: Keep retained workbenches isolated while switching between projects.
- 85a84ff: Keep pages and reusable viewers independent, derive headers from page presentation, and preserve navigation and focus.
- 7116e1b: Let collection badges open panels and other navigation actions.
- 85a84ff: Support independent resource viewers in tabbed collections and safe replacement from resource-free landing pages.
- 34f8998: Expose device-owned performance captures, recording exports, and Developer settings controls.
- dd5f406: Add optional bounded table and board queries with indexed page navigation and aggregate counts.
- e68ddda: Open workspace files without diff computation, preload Monaco alongside file reads, save workspace edits explicitly, and keep compact file trees within their viewport.
- ec820b7: Use hosted Cloud login by default while preserving self-hosted account service overrides.
- 85a84ff: Preserve each viewer's navigation context and prevent stale actions from crossing project or deletion boundaries.
- 4212050: Add shared keyboard actions, global panel/fullscreen toggles, Ctrl+Tab and numbered tab selection, automatic exit after completed actions, and a grouped palette reference with one default shortcut per action.
- 35226d1: Let extension status items open detail views in a host popover.
- 85a84ff: Support page-owned Main content, non-rendering page groups, and independent panel views with mode-owned fullscreen policy.

### Patch Changes

- b86f345: Add Home above Sessions, keep project navigation stable when entering and leaving tickets, place the mode return first in subnavigation content, and remove the desktop project breadcrumb button.
- cbafa28: Keep a closed collection landing tab, such as the Artifacts library, closed after reload.
- 4a7e459: Allow cards to move between every board column and remove drag permission settings.
- b85d464: Open the Side Panel without an error when its bubble is clicked while a project is still loading, and offer mode panels only in their own mode.
- b5d3e2c: Replace Storybook preview tooling with native Canvas composition and critical Playwright checks; limit visual verification guidance to critical risks; distribute UI Canvas as an optional extension with a working-with-Canvas skill and dependency-scoped frame startup.
- d2d73b8: Preserve live webviews and unsaved state when switching session previews.
- 85a84ff: Scope Main tabs and choices to their page, preserve viewer context and safe history replay, and resolve declared breadcrumb icons.
- fff7222: Restore page resources through history when a related preview closes and preserve legacy page headers.
- 0c308d9: Reuse installed default extensions and preserve hidden collection page state while deferring rendering until the page is visible.
- e3b8456: Move the performance meter and its details to the Prompt Studio Performance Monitoring extension, measure while that extension is loaded, remove the connection status badge, and keep status widget popover headers fixed with the scrollbar at the edge.
- fc61aec: Keep project switching and panel controls responsive, and preserve native performance sampling while a backend reply is pending.
- b393779: Hold Alt to preview keyboard shortcuts, select numbered tabs without entering shortcut mode, add G → H for Home, show Mod+P on Search, deprecate the Help shortcut layer, and stop looking up shortcuts while typing plain keys.
- e9ddc6b: Reduce shortcut discovery, unrelated region renders, and panel menu updates during resizing.
- d363d4b: Close a deleted resource's tab when deleting it returns to its parent collection page.
- c37aad4: Version core extensions independently, store extension data under full `<publisher>.<name>` IDs where each extension starts fresh, and add opt-in PSX registry installs.
- bf6b2d1: Use a 380 ms first-hover tooltip delay, show harness setting labels, reveal clipped tab titles, and keep full prompt history navigable while drafts are saved.
- 2cd86db: Match content panel surfaces and keep elapsed activity in the workspace header.
- 85a84ff: Scope static Main browsers to their page, offer resource viewers across pages, and preserve native navigation ownership and current resource breadcrumbs.
- 8729077: Keep host-required extensions enabled across projects and add app-wide panels with device settings.
- c241f7d: Keep the workbench panels, navigation header and status bar mounted when switching projects; only the previous project's views are released.
- 597ee3b: Keep navigation group drags from activating panel dropzones.
- 300f514: Show Settings in the project picker, hide background controls, and reuse installed defaults when opening the first project without reloading.
- b988745: Show navigation section groups without icons.
- d54da21: Show a minimal, borderless Main header with view menu openers on tabless pages, and keep those menus with their page content.
- ccefd1d: Render native view toolbar actions as xs buttons with a leading separator.

## 0.45.0

_2026-10-22_

### Minor Changes

- 57ac840: Let extensions read the Cloud account, devices and each project's sync status, and sign in, sign out or change which projects sync.
- c29a2bf: Release unused session resources after thirty minutes while preserving open tabs and active work.
- 9286f4a: Share harness controls and native resource actions with webviews and preserve popover keyboard focus.
- e7f8c90: Enforce independent mode panel permissions and share accessible panel controls across hosts.

### Patch Changes

- d63201a: Allow panel placement changes with valid move actions and clear insertion targets, and pin tabs dropped onto closed panels.
- d15c674: Render sortable subnavigation lists by visible rows, show declared structure before loading contents, defer row menus and editor mounting, and return session launches before agent startup finishes while preserving requests for recovery.
- f70dd3f: Present Main fullscreen while preserving the global panel layout and live views.
- aad171f: Resolve resource identifiers before running commands without a parameter form.
- 63d2424: Update ticket properties immediately while changes save in the background.
- 3d230ff: Fix theme selection from the command palette.
- bf68de5: Keep system errors in a scrollable status-bar widget with a count tag, keep action failures local, and align compact ghost alert controls with semantic interaction colors.
- 07028df: Keep desktop and browser panel controls together at the right edge and separate Windows and Ubuntu window controls.
- 2528225: Keep deleted resources closed and discard stale related-opening results.
- 9a6b0d2: Open large Planner boards faster after a restart, show loading placeholders until views and field labels are ready, and keep visible navigation mounted during refreshes.
- b7a29c2: Share open-tab inventory without retaining replaced default pages, save only customized layouts, index idle deadlines, cache session lists by their source tables, and stop retrying rejected retention claims while cleaning up lost responses.
- b23436c: Group the desktop maximize button with the top-bar panel controls.
- e7f8c90: Restore web panel controls and fix extension sessions, required panels, status widget sizing, tab menu dismissal, and resource actions.
- 2e021e3: Share local document edits across extension views before saving finishes.
- 1072010: Preserve retained views and menu focus, finish navigation rendering, prevent extension discovery from undoing uninstall, and wait for extension command exit on cancellation.
- c2807ac: Load tickets by ID without waiting for editor modules or reloading hidden boards.

## 0.44.0

_2026-10-18_

### Minor Changes

- e0d2a76: Add resource-owned related tabs with mode-scoped panels, remembered closures, temporary automatic reveal, pin-on-drop retention, and qualified activity-ordered session queries
- ea4a560: Share resource actions across navigation, tabs, and breadcrumbs and add a searchable session picker with live status indicators.
- e2b23f5: Add typed page params and persist extension-owned webview preferences on the server.
- 25c534b: Open related resources with a default-on Appearance setting, keep one leftmost preview per tray, and show preview replacement while dragging.
- 45580fe: Synchronize extension storage and declared artifact files transparently across enrolled environments.
- 452aeb8: Allow reordering saved views in Kanban boards and data tables with drag and keyboard controls.
- 7572b09: Repair extension logging, lifecycle events, webview context, test helpers, and notification snoozing; remove APIs deprecated in 0.43.1 with replacements listed in the extension API 0.2.0 migration guide.

### Patch Changes

- adc2df3: Create tabs directly in the chosen panel without disturbing other panels.
- 25c534b: Keep page context stable and restore tab menu focus.
- bcb38f8: Add linked count badges and restore document breadcrumb ancestry through owner resource resolution.
- fb0c413: Show full tab titles on hover and keyboard focus.
- 3157d46: Let resource owners open claimed file paths and show resource bubbles in rich messages.
- e419d9d: Add virtual board rendering, complete move callbacks, and schema-only view refresh.
- eb26d78: Show correct database ownership recovery and allow Retry as soon as recovery is visible. Wait for the first workbench load before showing quit confirmation, and update shared resource inspectors during navigation.
- e0d2a76: Restore each mode's panels and moved tabs, keep Main tabs on their page and Side/Bottom tabs across pages, restore live tab behavior, and close unpinned tabs on page navigation.
- 19c042b: Preserve complete command outcomes and share cancellable chunk streams across webviews, SDK and CLI.
- 83a7e7a: Use one webview host capability factory across dashboard, workbench, and testbench.
- a08ac05: Preview moves immediately for views using attribute callbacks.
- 310e039: Open core pages while extension startup continues in the background.
- 1dc235f: Keep navigation visible without load-error notices in the nav panel.
- cf0dd46: Add typed webview clients, shared host context, structured errors and event-driven query refresh.
- 0325001: Add shared session rename, archive, and guarded deletion actions with synced navigation and public SDK support.
- 26bb359: Add stable workbench bindings and isolate local runtime identities, connections, and caches.
- 83d67ff: Let extension tree rows show a tooltip anywhere on the row with the new `tooltip` field, such as a file's full path.
- 0a2adf3: Keep data table controls pinned while rows scroll and apply the selected theme to host terminals.
- 4b3c6cb: Place native extension controls in their Settings tab, save rapid edits in order, preserve status colors, and validate resource links against the enabled extension owner.
- e0d2a76: Keep shared resource tabs visible when moved into Main after leaving a resource page.

## 0.43.1

_2026-10-13_

## 0.43.0

_2026-10-12_

### Minor Changes

- 6001b76: Copy a link to the current page from the breadcrumb menu on every page.
- f0b78fc: Keep ticket drafts and attachments, remember the selected create action, align modal controls, preserve filter pickers, and keep settings Save controls visible.
- abff397: Add shared motion for tree reveals, panels, floating launchers, and newly streamed text with reduced motion support.

### Patch Changes

- 50dc299: Add searchable nested Notes with uniquely named folders, immediate creation, first-save titles stored in Markdown front matter, persistent subtree dragging, tab actions, and deletion-safe refreshes, confirmed deletion and optimistic rename and removal, hide Workspaces by default, keep nested context menus beside their items, and reduce sidenav footer spacing.
- f1022ff: Pass hidden resource parameters to dependent command choices.
- a4c23ad: Add native research agent controls, channel pauses, and manual Social radar sessions.
- f099340: Simplify the artifact library with separated project brief and system diagram buttons, make library breadcrumbs clickable, move resource actions into the breadcrumb header, add version icons, and register searchable artifact resources.
- 7ba285b: Load command-backed workspace choices in standalone and nested forms.
- c46643f: Keep the Secondary Panel closed when you add a terminal to the Main or Side panel.

## 0.42.0

_2026-10-10_

### Minor Changes

- c42bf30: Add persisted Sidenav groups with inline names, drag-and-drop membership, rename/remove group actions, and anchored Help and nested Hide/show items menus.
- 59dbcbb: Expose owner-handled resource drops with immediate previews and placement feedback, preserve identities and scopes within sortable navigation, and show selected panel resources and their actions in breadcrumbs, and support confirmed resource removals and optimistic renames across host UI surfaces, and retain loaded tab titles and actions during refresh.

### Patch Changes

- fc7db3a: Remove the automatic Related resources action from the shared header.
- c7713f3: Show assigned shortcuts under extension names, add main navigation and creation defaults with matching command palette hints, let idle navigation labels use the space released by hidden actions, and avoid unused schema snapshot extraction at startup.
- 73ed54c: Add complete queued request editing with recovery after dispatch and notices that clear on draft edits, atomic combining, native steering contracts, and spaced delete icon buttons; hide unsupported send-now targets and isolate packaged migration extraction between hosts.
- 5d47dfb: Add shared resource linking controls with owner search, live updates, and unavailable destinations.
- c7713f3: Show assigned extension shortcuts in the live keyboard shortcut reference.
- bf2bf8d: Keep the workbench fast while extension webviews stay open. Messages to a webview no longer leave a listener behind on the host window.

## 0.41.0

_2026-10-08_

### Minor Changes

- bd5df55: Boards and data tables, including built-in Workspaces, share search, a value-first filter picker with shared Value panels, full-width Apply filter buttons, persistent multiselect selection and footer actions, readable editable bubbles, compact icons and checkboxes, advanced AND/OR bubbles, boolean predicates, one sort in Display, and project-scoped saved views with layers-plus creation and grouped context actions; collections use one toolbar Filter action and show feedback when filters hide every item and no columns or group rows remain visible and data tables use pagination without a filtered-row summary; popovers stay anchored, use subtle borders, and avoid separator overflow; filter pickers are taller and constrain their height to the viewport, date editors use one exact-date Value field, scalar filter panels use full-width parameter fields and borderless text bubbles, view menus omit default actions, and columns can disable filtering, including Workspaces Diff.
- bd5df55: `@pstdio/ui` removes `FilterMenu`, `MANUAL_ORDERING`, `buildOrderingOptions`, `sanitizeFilters`, `sanitizeSettings`, `KanbanRendererFilterState`, `KanbanRendererOrdering`, `SortDirection`, and the data table `defaultHiddenColumns` and `defaultShowStats` props in favor of the view bar, view sorts, and `defaultSettings`; `@pstdio/workbench` drops the same kanban types and the data table column `defaultHidden` and `defaultShowStats` options.
- 1fd5b6d: Add project-scoped resource links through the SDK, HTTP, and CLI with owner policies and legacy anchor migration.
- ba05dcb: Add a ghost connection indicator and saved widget dragging and keyboard ordering in the status bar.
- e47a873: Add movable workbench tabs, subtle panel drop feedback, grouped context actions, destination-aware Add, layout reset, and session rename while preserving live views and page ownership.
- 1ff0825: Open chat file references through canonical document routes with source positions and workspace file links.
- 576eb55: Hosts can save the chosen theme outside browser storage: `ThemePreferenceProvider` accepts `storage`, and `Workbench` and `WorkbenchThemeProvider` accept `themeStorage`. `useThemePreference()` reports `pendingThemePreference` while a chosen extension theme loads.

### Patch Changes

- 13cd617: Fix webview tab drops and show single panel tabs beside menu openers.
- ba05dcb: Show backend connection loss in the status bar, retain loaded navigation, and reconnect stalled sync streams.
- 122103b: The theme picker starts on the chosen theme, Escape always restores it, and bridged webviews show one failure message in theme colors.
- 8faa1c7: Preserve navigation rows and live views during resource changes while selecting the open workspace correctly.
- 662cf1b: Remove unused runtime dependencies.
- 61bfc4f: Decide whether a ticket can start from its dependencies alone, and show why Run attempt cannot start a ticket in the dialog.
- 7691e04: Share one terminal session contract and one contribution id rule: the SDK exports `contributionRefId`, `commandRefId` and the renderer terminal types, and `@pstdio/ui`, `@pstdio/workbench` and the host use them instead of copies.
- 4b23942: Show Sidenav rows as selected after users move them into the header or footer.
- bb62889: Report command failures once at the UI action that started them.
- 2bf353b: Center status bar items in the space below the panels by removing the panel padding above the status bar.
- 2bf353b: Show status bar items that register after the status bar first renders.
- 8d68e16: Export `useCommandOptions` and `CommandOptionStatus` so hosts can load command-backed options outside command dialogs.

## 0.40.0

_2026-10-02_

### Patch Changes

- 20353d8: Fix panel menus to reopen attached when space allows, float in panels 580 px wide or narrower, and size floating menus to their content.
- a35bf53: Keep each project's layout, including the Side Panel, across project switches, reloads, and desktop restarts.
- da3a21d: Let users leave a Sidenav level through a project crumb that returns to their last root-level page

## 0.39.0

_2026-09-30_

### Minor Changes

- c223ff9: Add native view toolbar actions and command-backed parameter choices.
- c2992ff: Share saved board views and defaults across project clients and agents.
- 5208194: Add Sidenav levels for pages, keep header rows and pinned rows visible inside levels, and give Notes and Sessions their own lists.

### Patch Changes

- e367ed1: Tree and card menus check only the clicked resource's metadata, so they no longer pick up values from the open page.
- 365c0c4: Keep a session picked from a tab's menu in that tab, and reuse the tab already showing a resource after it switched in place.
- 5208194: Show where a dragged Sidenav row lands, including after the last row of a group or header, tint a group the row drops into, let rows be dragged out behind a group, and keep an emptied header or footer as a drop target.
- 2177594: Views keep loading until slow reads finish instead of failing with "The view took too long to load" after 30 seconds.
- 2566264: Shrink crowded closable tabs before scrolling, keep other tabs at their content width, and keep panel tab dragging within its row.

## 0.38.0

_2026-09-29_

### Minor Changes

- 2c33616: Add a `workspace` command param that lets users pick a workspace type and its fields, such as the base branch, like in Create workspace.

## 0.37.0

_2026-09-29_

### Minor Changes

- 498fa1f: Require explicit navigation and resource removal on extension API alpha.14.

### Patch Changes

- 4ec57a5: Keep shared navigation mounted during selection changes, support project-scoped extension navigation, and show settings entries as their data becomes available.
- d0b80f6: Keep controls Apply clear of the side panel button and save edited numbers on blur.

## 0.36.1

_2026-09-28_

## 0.36.0

_2026-09-28_

### Minor Changes

- 86d807d: Bound view reads, propagate cancellation, and refresh only declared data dependencies while retaining loaded content.
- 8012028: Open one folder per project and resolve files and sessions through Git-optional workspace providers.
- eca8486: Show workspace lists with five default columns, hidden statistics, readable badges and dates, and breadcrumb icons that match each workspace.
- dc5d073: Preserve complete conversation history across reads, checkpoints, and resumes with guarded run ownership.

### Patch Changes

- 840fb97: Center the Settings dialog close button and show ungrouped extension navigation, such as Notes, in the top sidenav section.
- 86d807d: Drop a data table's old rows when a declared context value changes, keep tree sections the user collapsed, and load only the expanded folder's children.
- 46276af: Keep single-resource Main views fixed without a redundant closeable tab.

## 0.35.0

_2026-09-26_

### Minor Changes

- 8bf80ba: Add workspace APIs and provider-based creation while preserving existing extension contracts during staged releases.

### Patch Changes

- b893c60: Render shared level glyphs in workbench icon controls.
- 9e4563d: Build browser libraries with the production React runtime regardless of the local development environment.
- f585ab6: Build published type declarations with rolldown-plugin-dts, cutting type build time from about 38 seconds to under 5 seconds.
- ffe4aa8: Fix native desktop runtime lifetime, extension loading and refresh, live table menus, and harness paths; defer diff and chart loading to speed up startup.
- 3c08334: Build with Vite 8 (Rolldown), which cuts a cold monorepo build to about 30 seconds.

## 0.12.0

_2026-09-25_

### Minor Changes

- a8f6354: Add handler navigation and resource lifecycle APIs while preserving existing extension behavior.

### Patch Changes

- 115222b: Show fresh document content on reopen and external refresh while preserving local edits.
- f0da855: Keep parent context keys when child extension contributions refresh.
- fbb0c3e: Keep tree navigation ownership and selection aligned with active resources.
- 979a962: Add isolated extension smoke checks, browser setup through bundled Bun, and host diagnostics.
- 5ed7348: Fix TSX file previews, keep editor popovers visible, and open terminal URLs with Ctrl-click or Cmd-click.
- Updated internal dependencies: `@pstdio/ui@0.26.0`, `@pstdio/sdk@0.25.0`

## 0.11.4

_2026-09-14_

### Patch Changes

- c27cf95: Preserve visited workbench views across page and mode navigation.

## 0.11.3

_2026-09-14_

### Patch Changes

- 7a4b8b6: Align Bun runtime and type definitions to 1.4.2 across development and builds.
- 500f117: Fix CI races and SSE shutdown errors, and speed up cold runtime, dashboard, and extension webview startup with Bun 1.4.2.
- Updated internal dependencies: `@pstdio/sdk@0.24.1`, `@pstdio/ui@0.25.0`

## 0.11.2

_2026-09-10_

### Patch Changes

- d35577e: Preserve each project's last page when switching desktop tabs and allow drag and keyboard tab reordering.
- 7f73b0a: Update active and inactive session tab indicators from live session state.
- 7f73b0a: Make notifications opt-in through Experimental → Beta features and update their entry points live.
- Updated internal dependencies: `@pstdio/ui@0.24.2`, `@pstdio/sdk@0.24.0`

## 0.11.1

_2026-09-09_

### Patch Changes

- 07a641c: Keep the ticket context when opening workspace files, block sending a message without a model, merge harness run defaults into the default model setting, and return to the ticket body when the open ticket file is deleted.
- Updated internal dependencies: `@pstdio/ui@0.24.1`

## 0.11.0

_2026-09-09_

### Minor Changes

- 8418ab0: Render workbench panels as rounded cards with grip separators that show a bar on hover, and make the activity bar, header row, and status bar flat.

### Patch Changes

- e7b0c05: Expose dashboard URL helpers and project-scoped webview subscriptions with shared event ID resolution and reconnect invalidation, and fix desktop startup and webview module reloads.
- Updated internal dependencies: `@pstdio/ui@0.24.0`, `@pstdio/sdk@0.23.0`

## 0.10.0

_2026-09-08_

### Minor Changes

- 14692cc: Add persistent desktop project tabs beside native window controls.

### Patch Changes

- 94943a0: Load code editor assets when an editor opens so workbench startup stays responsive.
- Updated internal dependencies: `@pstdio/ui@0.23.0`, `@pstdio/sdk@0.22.1`

## 0.9.0

_2026-09-07_

### Minor Changes

- 19ee208: Make grouped collection displays and board rules extension-owned instead of workspace and status special cases.
- 99d8075: Allow hosts to disable Side Panel detachment and customize its bubble icon.
- 99d8075: Revise workbench composition, package delivery, navigation, typed controls, and placement lifecycle across the extension API.
- 99d8075: Replace hybrid pages with separate static and resource pages, explicit parents, and panels that follow the selected resource when closing tabs.
- 99d8075: Unify mode panel policy, preserve visibility controls in custom navigation, and use layout state for docked panels.
- 99d8075: Replace the placement lifecycle flags with one explicit model: static items declare `presence`, resource bindings require `cardinality` and own their Add panel `add` action, page slots use `openOn: "page-resource"`, keybindings execute navigation `action` values, and region size policy moves to mode and host `regionSettings`.
- 99d8075: Replace Extension Lab with five complete showcases and support mode themes and chrome.
- 01911e8: Add typed workbench pages, panels, locations, regions, and navigation validation.
- 99d8075: Unify Core and extension view authoring, compose Sidenav placements as vertical sections, move Lab and Tickets onto canonical page navigation, hide template settings without a provider, keep new tabs at the right edge, and render one tab status glyph.
- 1d30451: Add a mount-scoped `artifacts.read` webview capability with typed client reads (list, readText, imageUrl), host-enforced mount confinement, size limits, a raster-image allowlist, and short-lived signed image URLs

### Patch Changes

- 272f9a4: Roll back failed dashboard extension contribution refreshes.
- 99d8075: Hide single panel tabs by default with an alwaysShowTabs option and center status bar items vertically.
- c84459e: Define one contribution-ID grammar (lowercase kebab-case segments separated by dots), enforce it as an error in `pst extensions check`, resolve host-published refs without owner prefixing for every contribution kind, rename first-party ids to the grammar (extension API 1.0.0-alpha.6), and migrate stored automation scopes, runs, schedule and skill preferences to the renamed ids.
- 99d8075: Fix onboarding page navigation and resource tab add actions.
- 99d8075: Simplify the Kiln showcase and add a Three.js editor with a fixed-height animated track timeline.
- 99d8075: Hide single panel tabs and omit empty attached side panel headers.
- 99d8075: Fix Planner property controls and honor declared ticket file selection.
- 99d8075: Fix ticket navigation, file refresh, workspace actions, and session opening and closing.
- 2ac2e6a: Render extension-owned template and resource parameters as modal dropdowns.
- 99d8075: Fix page panel closing and explicit navigation; validate public extension examples and authoring guidance.
- 99d8075: Preserve Side and Secondary panel visibility and selected tabs through Back and Forward navigation.
- 99d8075: Remove the helper sentence from editable workflow status settings.
- 41e1e8f: Show resource actions on tree rows while preserving file selection and workspace permissions.
- 99d8075: Open an empty dashboard chat panel with a session tab and keep workspace Changes and Files fixed.
- 99d8075: Hide template settings without editable extension templates and remove runtime template creation.
- 8e003d4: Replace the Ticket board settings panel with state commands on each ticket status
- 99d8075: Keep Files and Changes independently closable on workspace pages.
- Updated internal dependencies: `@pstdio/sdk@0.22.0`, `@pstdio/ui@0.22.0`

## 0.8.0

_2026-08-27_

### Minor Changes

- 5329cb7: Replace overlapping extension UI contracts with alpha.4 views, placements, navigation, and shared workflow statuses.
- d7a5b16: Add generic resource menus, dashboard anchors, and contribution diagnostics.
- 545d925: Add stable workbench views and migrate extension navigation.

### Patch Changes

- 004b96c: Preserve extension command responses, register extension shortcuts, and restore artifact workflow behavior.
- 24fcc75: Fix PS-296 workspace, terminal, shortcut, chat tool, and skill ownership regressions.
- 82138c3: Update the Bun toolchain requirement to 1.3.14.
- Updated internal dependencies: `@pstdio/sdk@0.21.0`, `@pstdio/ui@0.21.0`

## 0.7.1

_2026-08-25_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.20.0`

## 0.7.0

_2026-08-24_

### Minor Changes

- 88e89b2: Add workspace file browsing, stable Monaco editing, file and folder actions, drag-to-move entries, file icons, live change badges, current and fork-point Changes views, and macOS Finder reveal.

### Patch Changes

- 4f0094a: Allow project creation without detected harnesses, preserve project selection controls, and block input behind overlays
- dd7fa91: Support extension command file parameters through the parameter editor, workbench upload preparation, and command-scoped API storage.
- c257623: Prevent project picker backdrop clicks from reaching the page and print authenticated isolated dashboard URLs.
- c257623: Keep the settings overlay fixed while panel content scrolls, and keep the Extensions toolbar visible without overview counts.
- Updated internal dependencies: `@pstdio/ui@0.20.1`, `@pstdio/sdk@0.19.0`

## 0.6.0

_2026-08-21_

### Minor Changes

- 76b5f72: Add editable rich Markdown tables and native heading navigation.
- b0457fc: Add explicit event-driven refresh contracts for native extension renderers.
- fcd283d: Let panels place every native renderer through one renderer reference.
- 86f01d9: Remove unwired extension renderer surfaces and legacy navigation metadata.

### Patch Changes

- 8b7adf9: Add the atomic workbench navigator: mode and resource commit together with one layout-scope rotation, incompatible modes restore their last or default compatible resource, and history replay uses the same transaction
- e2b8668: rewrite documentation, skills, and templates in plain technical English
- 8b7adf9: Make resource hierarchy traversal cycle-safe and keep breadcrumbs on the acyclic resource path
- 8b7adf9: Add composition conformance fixtures: two Lab modes over one shared resource, a cross-extension inspector in the Planner ticket slot, and the tests that lock both in
- 8b7adf9: Add the workbench composition resolver: one reconciliation pass restores required placements on every context activation, panel menus follow their owner panel, and layouts from older schema versions are discarded
- 883e31b: Add explicit row activation callbacks for data table and Kanban renderers.
- 70135ed: Restore closed optional composition panels from Add Panel.
- b0457fc: Keep editor focus and selection across saves: the markdown editor no longer reports the initial content import as an edit, saves of unchanged content are skipped, refresh events during a save are treated as self-invalidation, and a reload only remounts the editor when the content actually changed.
- 7cb9939: Replace renderer-owned command bindings with private callbacks.
- 8b7adf9: Preserve editable file drafts, focus, and revision-aware refreshes across save and recovery.
- 4dc237f: Share renderer invocation context contracts across first-party renderers.
- b0457fc: Fix ticket view UX: enum dropdowns are portaled so panels no longer clip them, tree node resources share the host's canonical URIs so reopening a ticket from the sidenav keeps its properties menu, navigation entries render above the active resource's tree, and reopened documents mount from a content cache instead of a spinner.
- 7c538c9: Unify extension navigation targets and placement strategies.
- 62aedfb: Make composition the sole owner of panel placement and expose placement-aware panel queries.
- Updated internal dependencies: `@pstdio/sdk@0.18.0`, `@pstdio/ui@0.20.0`

## 0.5.0

_2026-08-13_

### Minor Changes

- 0818856: Add a settings overlay header, widen the settings dialog, make settings nav groups non-collapsable, support contentWidth/contentMaxWidth on overlay widgets, and keep overlay dialogs open when interacting with nested overlays.

### Patch Changes

- 0cfd2c8: Persist Side Panel tabs, presentation, session selection, and chat drafts while showing ticket workspace sessions.
- 0917cfb: Recover navigation when persisted extension modes are no longer registered.
- 541ec5d: Honor extension panel placement when registering and opening workbench tabs.
- e777925: Reconcile extension-owned layouts in local dashboard storage.
- d9b7d32: Restore terminal connections in Vite development through runtime WebSocket configuration.
- 9bfcaf1: Build every command parameter form from param editor rows so ticket actions like refine and break into sub-tickets match the run attempt form
- c9fffc3: Keep run parameter menus interactive above dialogs and add icon-aware searchable grouped selections to the standard editor layout
- b66ef5d: Add Mod+Enter accept shortcuts to modal submit actions.
- b8059df: Ensure workspace terminals use their effective directories and render content when the bottom panel first opens
- 8d1b072: Show Panel icons in tab dropdowns and on added Sub Panel tabs; render data tables instantly with a skeleton while the first query loads
- d9b7d32: Restore terminal tab selection after project layout changes.
- 8d1b072: Add workbench foundations for extension mode chrome: panel icons, native activity items with a host-rendered rail, mode-scoped activity/status regions with sidenav ownership, Side Panel resource inspectors for side-only kinds, native-bodied panel menus on webview panels, a guard that keeps Sub Panels out of Locations, instant cached rendering for table and controls panels, and reconnecting extension webviews after iframe reparent reloads.
- Updated internal dependencies: `@pstdio/sdk@0.17.0`, `@pstdio/ui@0.19.0`

## 0.4.0

_2026-08-04_

### Minor Changes

- 225af02: Add multi-row selection and bulk actions to DataTable renderer contributions

### Patch Changes

- 053867b: Add complete parameter editor parity and preload file renderers for reliable document startup.
- Updated internal dependencies: `@pstdio/ui@0.18.0`

## 0.3.0

_2026-07-28_

### Minor Changes

- 488d0cb: Add vertical split resizing, persistent Secondary Panel state, and terminal tab restoration
- ec66e9e: add resource preview tabs and project-stable Side Panel arrangements
- fdec3b2: Derive ticket and workspace breadcrumbs from canonical hierarchy edges with atomic linked-resource history.
- 7e9c33b: Add a first-class workbench data table renderer for modules and extensions
- 43a57b9: Rename the data renderer API to kanban renderer and adopt the saved-view Kanban design.
- 39de767: Restore ticket interactions and settings, add renderer-owned create forms, and refresh local extension modes.
- 397e448: Generalize the Side Panel controller and preserve its live host across attached, floating, and closed modes.
- d990134: Collapse narrow Panel menus into their owning header and prevent preview tabs from duplicating existing content.
- 336b8be: Place resource actions beside rows and selected breadcrumbs
- da4ea62: Rename Sidebar to Sidenav and add persistent Sidenav visibility and ordering
- 73bc10c: Preserve mode-owned layouts while switching panels without resetting project chrome.
- 1525fed: Restore resource-owned panel layouts across navigation scopes
- 9c5337a: add independently attachable menus to every workbench panel
- aaf9e96: Match the canonical desktop workbench geometry and migrate layout contracts to Region terminology
- d5455b0: Render create forms from the full param vocabulary and the resource's own editable attributes: add markdown and files field types, localize field and chrome copy, and reject unsupported param types instead of dropping them.
- 0e8df32: Add composable Panel tabs and shared add-panel discovery.
- b4b601b: Unify Workbench panel authoring, presentation, navigation, and persistence APIs
- 920fdb7: Keep the full-height Side Panel live while it closes and reopens from Nav Chrome.
- ac90b19: Put navigation history, breadcrumbs, and region controls in persistent Nav Chrome
- 9c5337a: formalize extension roles and persist project-scoped workbench navigation

### Patch Changes

- b22eff8: Persist the Secondary Panel state and keep it closed on first dashboard open.
- 8f4b5f8: Fix workspace terminal cwd inheritance
- ab427b9: Preserve the floating Side Panel when adding a panel tab.
- 5141b36: Migrate the chat UI to the latest design system. Sync the dark-mode neutral and status-border color tokens (and a new `bg.elevated`) to the Pencil source of truth and make the primary accent mode-independent; rebuild the composer so the model, attach, and send controls share one 28px row with the editor; move the workspace hub to wrap the composer with the workspace selector, an open-workspace icon action, and ready/setting-up/failed states; replace the "Working…" label with an elapsed-run-time indicator; and add a `ConversationBrowse` scrubber. Breaking: `ChatPanel`/`ChatInput` drop the `repoMenu` prop and `ChatWorkspaceHub` replaces `changesLabel` with `workspaceControl`.
- 0e8df32: Fix workbench navigation, panel menu placement, terminal actions, and extension webview scrolling
- 1014f2f: Carry recovery and validation steps in shipped messages and skills instead of pointing at repository-only files
- Updated internal dependencies: `@pstdio/ui@0.17.0`, `@pstdio/sdk@0.16.0`

## 0.2.1

_2026-07-09_

### Patch Changes

- f7e81ee: Declare `@pstdio/sdk` and `@pstdio/ui` with caret version ranges instead of `workspace:*`. `changeset publish` runs npm, which does not convert the bun workspace protocol, so `@pstdio/workbench@0.2.0` shipped unresolvable `workspace:*` dependencies and could not be installed outside the monorepo.

## 0.2.0

_2026-07-09_

### Minor Changes

- eeaaef2: Publish the workbench as a standalone, self-contained `@pstdio/workbench` package. The build inlines its private workspace dependencies (`pstdio-extensions`, `pstdio-api-contracts`) and externalizes shared peers (`react`, `@pstdio/sdk`, `@pstdio/ui`, Chakra), so external apps can build a workbench host and mount extension webviews. Adds a `./webview-runtime` entry point that serves the inlined guest runtime bundle.

### Patch Changes

- Updated internal dependencies: `@pstdio/ui@0.16.0`, `@pstdio/sdk@0.15.0`
