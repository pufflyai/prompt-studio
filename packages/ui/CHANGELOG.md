# @pstdio/ui

## 0.54.0-nightly.20270101030212

_2027-01-01_

### Minor Changes

- 2296497: Show the tickets, sessions and previews linked to an Activity comment with `Activity.Resources`. Long lists collapse behind one button.
- a0e012a: Show when another participant is typing a new Activity comment or a thread reply.
- 9c01120: Fit more controls in a panel with `density: "compact"`. Text fields take `rows` and `hideLabel`, and one action can be `primary`.
- 9c01120: Arrange a dashboard's header row yourself with `header`, which hands you the title and each editing control. The row is now as tall as other header rows, and all its buttons match.
- 9c01120: Define the layout of all nine native view kinds in extension JSX. Existing declarations retain their default layouts. Use isolated React entries for custom components with hooks and event handlers.
- 9c01120: Show list attributes as plain text columns with `display: { kind: "text" }`, and make a row stand out with `emphasized`.
- ac913bd: Quote part of a conversation in your next message. Select text in a session and choose Quote to add it to the chat input.
- 9c01120: Compose actions and child panels directly with the view body. Keep extension controls out of tabs, breadcrumbs and header menus. Existing installed packages retain compatibility adapters.
- f1a9fc3: Show participants, follow a presenter and highlight a selection on a shared board.
- 73ef071: Boards, tables and lists use less vertical space. Saved views, search and filters share one row with the buttons of the view, and with the tabs of the page when it has sections. A board or table with only one saved view no longer shows a tab for it.
- f4e24cc: Let chat views offer a suggested reply that Space fills in, and let extensions ask a model for a short text without creating a session.
- 9c01120: Count in frames on a `KeyframeTimeline` with `timeUnit="frames"`.
- 2caf21a: Remove machine tokens, the notification inbox and concurrency limits. Migrate clients to paginated queries and extension API 0.7. Existing user extensions targeting 0.6.7 keep their manifests and data. Replace calls to removed APIs. The upgrade exports inbox history beside the database and discards machine credentials.

### Patch Changes

- 9c01120: Extension views can place `<Activity />` above or below their body, so comments and changes sit under a document. Controls views can use a `tokens` field, which shows each entry, such as an email address, as a bubble. Menus and popovers have rounder corners. A side panel stays docked or floating when you hide and reopen it.
- 4b0917f: Boards, lists, tables and controls open without showing the page loader first. Prompt Studio loads their code shortly after it starts, and a view opened before that shows its own skeleton. `@pstdio/ui/data-table-skeleton` and `@pstdio/ui/kanban-skeleton` provide these skeletons without the full components.
- 240ab0f: The chat input's "to queue" hint shows Enter as a key, and shortcut hints show Enter with a return-key icon.
- 6822bc5: Keep the chat cursor visible. During a response, Enter steers when available and otherwise queues. Command+Enter on macOS or Ctrl+Enter elsewhere always queues during a response.
- 9c01120: Clear a number field or type a number outside its range without saving a wrong value. A rejected change to a control returns to the saved value and shows the reason below that control. Panel buttons sit at the panel's end of the row and are filled only while the panel is open, and a page's Activity button joins that row. Typing over a triple-clicked paragraph no longer merges it with the next block.
- ec97428: Keep typing smooth while sessions stream: closed workspace and model menus no longer re-render their rows on every update.
- 60c161f: Keep panel menus closed until you open them and prevent resizing a panel from reopening menus that no longer fit. Files opens with a file list beside the editor and switches between the list and document on narrow screens.
- 9c01120: Draw a line between the content of a composed extension view and its header and footer, and put a toolbar's line on the side that faces the content.
- 9c01120: Keep boards, tables, transcripts, terminal messages and action labels visible and scrollable inside Row and Column, and keep the default spacing between grouped parts and custom card content.
- 9c01120: Show a view's actions, and a page's Activity, as icon buttons with a tooltip. The menu of a saved view no longer scrolls when it fits, and its Delete entry looks like the other delete buttons. "Back to project" works when the last project page now belongs to an app.
- dcae332: Close project windows independently, show updates in every project window, and preview shortcuts with Command–Option or Control–Alt in tooltips. Keep icons visible, tighten the breadcrumb controls, and align floating panel margins.
- 9c01120: Text is one pixel larger at the small and default sizes. View and filter rows are as tall as tab headers. The menus of a tab and of the current page list actions first, then **Panel** with the moves, then **Location** with Copy link. A view beside the page no longer repeats its tab's menu behind a "…" button. The fullscreen button only appears when the mode has another panel to hide.
- 6b73302: Move dragged items and panels with the pointer and show neighboring items in their new positions before release. Highlight destination groups with the Kanban highlight color. Keep dragged panels above sticky headers and let neighboring panels fill the space during the move.
- 9c01120: Every scrollbar has the same size and color, also in extension webviews. Collapsible groups of a properties form use the same heading as the sections of a list.
- 3a7a1ad: Use `pst` in CLI help and examples, accept short runtime settings and extension manifest fields, and open existing `pstdio://` resource links alongside `pst://` links.
- 7843e90: Load the chat link parser from `@pstdio/ui/chat-links` without loading the chat panel or Markdown editor.
- 7843e90: Load fewer scripts when reopening a project and verify the desktop runtime during Debian installation and updates.

  Keep text typed just before a session closes in the editor's pending changes.

- 9c01120: Menus are as wide as their content and keep a small distance from the panel they open from. A side panel that you close stays closed when a slower action finishes afterwards. A document keeps saving when only another field of the same record changed, such as a note's icon, and a slow reload no longer brings older text back while you type. An empty activity list shows a small message without a title.
- cb1272b: Pressing Enter as soon as a `#` suggestion appears picks it instead of sending the message.
- d7aee2d: The `#` reference menu shows single-line results as each source answers and reuses the last results for the same search.
- 351701e: Strike through text from the rich text selection toolbar or with ⌘⇧X (Ctrl+Shift+X on Windows and Linux).
- 9c01120: Draw the `full` radius as a real pill on wide elements instead of an ellipse.
- ad89538: Keep workbench views and status controls usable when a sandbox blocks browser storage.
  Continue scrolling the article when a long alert reaches its end.
- ba34898: Select several files and folders in the Files tree with Shift-click or Cmd/Ctrl-click, then delete or move them together. Delete commands run from menus and tables now always ask first.
- 99820c3: Show a session's status as a tooltip on its icon in the Sidenav and resource lists, and read the status in plain words. Show navigation tooltips beside the panel to keep its rows visible.
- 2e9e7ee: Open status-bar popovers from keyboard shortcuts and links, add the Sessions widget flag, and remove the floating Side panel bubble. Status-bar items can show a label, an icon and a new-activity dot, and open a view in their popover. The Side panel shortcut now reopens the Side panel in Main fullscreen. Tree rows that save their own moves, such as pinned sessions, can be dragged out of their group and onto any panel, and those drops show at once. Date labels and empty-state rows are plain text instead of buttons.
- 3f87cb4: Settings support icon buttons beside group headings and compact inline forms that share the page’s save and reset controls.
- 3cf2be6: The sidenav slides in when you open a section with its own navigation and slides back when you return, unless your system asks for reduced motion.
- 3e5a294: Sorted Kanban boards and lists no longer make cards look reorderable within a column. Cards still move to another column, group or lane.
- f97cf36: Keep drag helper types compatible with strict React 19 projects.
- b305722: Keep completed preview tours closed and failed views recoverable, keep dragged items solid and in line with their list while the others slide aside, and keep fixed tree rows still during drag and drop. Navigation groups, status widgets, project tabs and tools make room without covering each other. Carry a whole panel under the pointer while its neighbors slide aside, and put Navigation, Main and Side in any order from left to right. Edit queued messages directly in the chat input. Project mode now opens former bottom tabs in Side.

## 0.53.0

_2026-12-18_

### Minor Changes

- d967aa9: Save collapsible swimlanes by a single-select field in each board view and move cards between lanes, columns and groups.
- 283072c: Type # in chat or Activity to find a project resource and link it to the conversation when you send.

  Group resources by type and press Enter to select before sending. The # menu uses the same rows as resource search. Click a badge in the chat input to open the selected resource or read the skill instructions before sending. Chat keeps angle-bracket placeholders visible.

  Show up to 20 recent results per resource type in the palette and composer. Search by title or shorthand to find older items. Selected references stay with saved chat drafts. Activity handoffs include references from earlier replies and allow retrying failed links. Slash commands include project skills and available sign-in actions. Resource providers can return a continuation cursor.

- 3aa76c6: Let themes set document text size, line height, heading sizes and heading weight in the rich text editor.
- d967aa9: Let companion extensions add a compact lane to a native board.
- ab162a5: Manage scheduled tasks in Settings → Project → Automations. Appearance no longer has a global related-resource switch. Project deletion actions now use danger alerts. Use the same settings rows, visible descriptions and labeled controls across app and extension preferences. Open extension preferences in Settings from the new Configure button and let custom editors declare which fields they handle.
- 72cce3d: Let extension editors show unsaved changes on their own workbench tabs.

### Patch Changes

- 1b732d8: Keep chat typing, streamed replies and session navigation responsive by skipping unchanged rows. In narrow panels, the outline slides out from the edge and the docked composer has square corners. Prompts scroll with the conversation.
- 97754ca: Attach JPEG images and text files of any extension, including patches, to chat. When a file fails, chat names it and keeps uploading the rest.
- e1c89ee: Let extensions group settings in submenus under Project or Workbench, attach prefilled commands to individual groups and show model controls only when needed. Keep credential fields inside the settings form.
- 355a010: Desktop notifications start on and silent for questions, approvals and completed or failed agent sessions. Choose Never in notification settings to turn them off. Allow individual extensions to request alerts for their own resources with `ctx.notifications.desktop`.
- 3e2528e: Enter, replace and remove credentials in the extension’s own settings. The host manages the saved values without a separate Environment access page.
- ef5ad52: Show chat outline previews immediately when hovering over a turn.
- 464eb73: Keep board search counts and highlights in sync with the displayed results when filtering by parent.
- b68202e: Keep the Implement Ticket model dropdown open when switching providers.
- 6fa289b: A message sent to a running agent no longer locks the composer while the agent finishes its current tool, and the running tool keeps its progress spinner above the message until the agent reads it.
- eda298e: Jump directly between turns in narrow conversations. Hover or focus an outline mark to preview that turn without shifting the transcript.
- 17aa2b7: Open `pst://` resource links from chat or another app. The desktop app switches to the linked project, even when starting up.
- 34fda5a: Allow extensions to link web resources to tickets, sessions and other resources and open them directly in the browser. Show status icons and an up-right arrow for external links. Refresh live statuses in visible views, the link picker and the command palette. Show resources on a single line in the command palette.
  Group saved links by resource type and support collapsible groups that start open and remember their state after refresh.
  Match linked session icons to the current session status across resource views.
- 4d88f55: Clicking an image attached to a sent chat message opens a preview of it, and SVG attachments show their thumbnail and preview.
- 274c356: Keep the copy button, timestamp, and avatar below user messages in sessions.
- ef5ad52: Drag pinned sessions back to history and keep list spacing stable when pinning or unpinning.
- 199d657: Size extension status popovers to their content and scroll when they reach the window edge.
- 5869c01: Reduce layout work while replies stream and keep long messages scrolling with the conversation.
- 3326249: Open Prompt Studio page links in tickets and other Markdown documents inside the app, with Back returning to the document.

## 0.52.0

_2026-12-15_

### Minor Changes

- d01f330: Let themes set button, field, tab, scrollbar, selection and focus styles, and apply them in extension webviews too; keep danger buttons neutral until hover and menu highlights readable.
- 53a8841: Install an extension from a folder with Choose folder, or link a shared folder, such as one in OneDrive, so its changes arrive as updates.
- 657e2de: Add `SettingsList`, `SettingsGroup` and `SettingsRow` for settings screens: each row puts its label and description beside a switch, selection, value with an action or custom control, wires them to the control, and stacks wide controls in narrow panels.
- 5eafd11: Allow data tables to use caller-owned page controls and controlled search; expose the shared expandable view search field.

  Use a single overflow icon for table row actions and keep its cell from adding a truncation ellipsis.

- a180414: Themes can now choose a display typeface, a document typeface and a link color. Set `displayFontFamily` and `documentFontFamily` in `pstdio.uiCore`, and `textLink.foreground` in the theme's colors. Rich text uses the document typeface and the link color. Themes without them look the same as before, except that links in Markdown tables now use the link color (blue by default) instead of gray, like other links.

### Patch Changes

- 7125839: Align activity icons with their rows and show the Enter shortcut on enabled replies.
- df9d82e: Pressing Home in a long conversation now goes to its first message, after clicking message text or with a control in the conversation focused. Before, it could stop partway down while earlier messages were still loading. Home inside a scrolled tool output still scrolls that output, and in a conversation with nothing to scroll it no longer stops following new messages.
- f219a0f: Keep the chat draft focused during attachment uploads, left-align user message details, and hide assistant message actions before tool activity.
- 15052fa: Open the file picker directly from the Image command and display picked or dropped images inline in notes and tickets.
- 0bff08c: Keep collection titles visible when badges overflow, reveal clipped navigation labels, and open existing Planner tickets in Side.
- 6abcbfb: Keep the chat input compact: one device and workspace menu, attachments, model controls and send in a row under the message, a focus tint instead of an outline, and user message details under the bubble on hover.
- 8466fbc: Keep the Copy code button behind overlapping floating panels.
- 5c7ca65: Sign in from Settings → Cloud to publish, download, and sync projects with the built-in Cloud controls. Choose a self-hosted deployment under Advanced.
- 7e19318: Send a draft directly to a supported running response with Command+Enter or Ctrl+Enter. Queued messages appear without a sending label.
- 4a4fac0: Drag the sidebar, Side Panel, and Bottom Panel dividers inward from the edge to reopen and size them.
- 8153ff3: Keep closed workbench panels flush with a narrow drag-to-open strip, preview a dragged panel at its docked size instead of showing edge drop zones, and place the panels directly under the project tabs.
- fdcd76b: Keep replies readable when saved conversation history repeats a message ID.
- fa4d68a: Move through tabs, trees, boards, tables and pickers with one Tab stop, arrow keys, paging and type-ahead.
- e5bd804: Render editable native resource-list boolean properties as labeled On/Off switches.
- 03abd4d: Add help to Planner workflow settings, align the reviewer model picker, and default the automation limit to eight tickets. Planner uses Done, Blocked, In Progress, and In Review for new workflow configurations.
- e594bfb: Make Send answer a primary action, align user avatars and timestamps, and make project search and keyboard highlighting work in resource pickers.
- 1d0c931: Keep typing responsive in long chats and reduce repainting of settled messages during live replies.
- 2c7f231: Let native chat hide response activity between turns while keeping Stop and follow-ups available.
- 7ca2b00: Rename notes and folders in the navigation tree, name new items inline, and keep the destination folder open.
- 7e19318: Show queue merges and reorders immediately, accept another drag while a change saves, and refresh only the queue after an edit.
  When a send is unconfirmed, keep the text in the composer and let people resume sending from the conversation.
- fbf7406: Keep older messages steady when scrolling through a long conversation for the first time.
- 63c0735: Keep navigation groups collapsed when revisiting a subnavigation, preload themed status widget details, and size the quota widget to the readings it has.

## 0.51.0

_2026-12-08_

### Patch Changes

- 51a4e71: Show either the running command or thinking on the live activity line, display command counts with expandable results that omit commands already shown in their titles, and reveal timestamps and message actions on hover or keyboard focus. Show workspace activity while reading older messages and mark new arrivals in the transcript.
- 51a4e71: Show whether the agent is thinking, running tools, or responding. Give Codex tool activity readable labels and icons, and display native collaboration events in live and restored conversations.
- 7929c2b: Resize data table columns from their dividers, reorder them by dragging headers, and select the active sort again to clear it.
- 8528434: Use upstream editor and menu fixes and keep focused Canvas controls in view while overlays open.
- 15526bb: Restore document focus after command navigation and keep context menus usable after closing a dialog.

## 0.50.1

_2026-12-03_

### Patch Changes

- 02f468e: Center short tab labels and Markdown checklist checkboxes; Shift+Enter in a Markdown list item continues in a plain paragraph after the list, and items indented with Tab save nested under their parent. Activity: Enter sends and Shift+Enter starts a new line, replies open from a Reply button in a popover, placeholders start at the left edge, and comments from this device show an avatar.
- 06966e0: Label the chat interrupt button consistently across conversations.
- 9661489: Show a static Cloud sync indicator, reopen closed tabs from their panel, and group the Planner timeline by ordinary ticket tags while keeping milestone settings. Conversation errors fill the message width and remain visible without a dismiss action.
- ff68389: The Divider slash command inserts a divider, the conversation outline fits the full height without a scrollbar and shows its tooltip at once, and Rename view and Insert image accept Mod+Enter.
- cc3b4a9: Keep a terminal connected and showing its output after switching to another desktop project tab and back.
- 9be4dd8: Tree lists keep long labels inside their container, so trailing counts stay visible instead of being pushed out by a wide row.
- 1df3089: Open tool-heavy sessions without rendering off-screen reasoning and tool calls.

## 0.50.0

_2026-11-30_

### Patch Changes

- 76336ba: Keep escaped placeholders and dollar prices editable and recognize adjoining formulas in Markdown notes.
- 5011c17: Update note checkboxes immediately, use Enter to toggle a focused checkbox, and hide floating Side Panel resize handles during snap drags. Allow a standalone resource page to reuse its viewer when switching resources.
- 8aeb288: Keep the session composer editable while a message sends so you can draft the next one immediately.

  Make web URLs in alert titles and messages clickable.

- af86656: Avoid forcing layout while mounting overflow tooltips so newly opened views can start loading sooner.

  Avoid reading unused inherited indentation while clearing zero indentation in the host Markdown editor.

  Apply region focus requests before replacing mounted content while preserving keyboard mode, focused child editors and complete focus context.

- 91d0798: Focus newly opened Markdown documents so you can start typing as soon as they are ready.

## 0.49.0

_2026-11-29_

### Minor Changes

- 1fd4c3c: Add scatterplots, ring charts, custom dashboard content, and page-owned dashboard toolbars.
- 0af6825: Edit dashboard widget descriptions and chart colors. Prefill custom widget headings and keep Cancel and Apply on the right.
- 1c8b09a: Expose scoped Markdown plugins and selection toolbar slots, preserve captured editor context for contributed commands, and let Activity own a minimal anchored comment input and independent inline thread replies. Add a native unsent session draft action that preserves existing browser draft isolation.
- bce3bc0: Move the Side Panel with consistent drop feedback or free positioning, resize from the available top corners for its alignment, and choose the bubble visibility and default panel in Appearance settings. Move the complete Bottom panel into a closed Side Panel while preserving both trays and their drafts.
- d7bb3ed: Show the animated Prompt Studio logo while pages, panels and dialogs load, with new `LoadingState` and `LogoLoader` components; the action bar, navigation and status bar show skeletons instead.
- 26262f1: Preview, complete and cancel numeric property gestures with mixed values, units and retained authored drafts.
- 6d70a09: Navigate conversation turns and identify attributed messages by sender.
- 026e2e3: Show settings, notification changes, resource changes, and collection edits immediately across views. Keep failed and uncertain drafts available through System activity.
- 1c8b09a: Expose live workbench context to agents, preview resource links beside their source, add Markdown Find and passage discussions, manage nested navigation visibility with eye buttons, preserve navigation fonts, open selected conversations at the latest message, and recover compatible extension upgrades without losing local files.

  Tell extension settings editors when Reset discards their pending changes so inline fields can clear their drafts.

### Patch Changes

- aaf35b1: Keep a conversation stopped when a previously queued scroll event arrives after following is disabled.
- 9303acc: Show occurrence counts for repeated polling prompts and errors in session chat.
- 0ea67fc: Keep clipped Kanban cards whole when dragging and wait for earlier moves before running a column action.
- 0ea67fc: Keep Planner moves, column counts and ticket deletion optimistic. Load the first board page independently of filter counts and preserve loaded pages when switching between board and list.

  Show skeleton rows during list pagination, inside groups with unloaded items.

- 0ea67fc: Keep optimistic Kanban changes visible across navigation and show whole-view totals in paged filter pickers.
- 9469636: Keep a chat's reading position when its panel is hidden while the conversation is still scrolling.
- 79b5149: Keep panel resizing under the finger that started the drag when another finger touches the screen.
- 328fb5d: Switch between open session tabs without rebuilding their conversations; return to the latest reply only when something new arrived.
- 1c8b09a: Hide placeholder avatars for local users in chat and Activity while preserving named participants and action icons.
- 4c4b384: Open newly saved tickets directly from the creation form while the board refreshes and attachments finish uploading.
- b9d46b0: Load more Kanban cards and list rows automatically near the end of the visible content.
- 0ea67fc: Show skeletons for Kanban pagination and pause them while cards move.
- 889efc0: Keep keyboard focus on a Workbench panel header when a restored terminal finishes loading.
- 47960a3: Keep view controls and resource menus with their live page or tab, support movable menu headers and bottom menu presets, and align web app headers with desktop. Add the public header-view contract and TextPen icon for extension consumers.
- ce8dca2: Keep modal drafts open when Escape closes a just-opened popover.
- b697943: Show compact sender avatars alongside message actions. Click a session avatar to open its conversation. Outline marks animate on hover and focus.
- 80fce4d: Reopen closed sessions at the latest reply and run queued follow-ups in the order shown after reordering.
- 9dd9fff: Dismiss popovers and tooltips when navigating away from retained views. Preserve unfinished popup fields when a retained workbench is suspended.

## 0.48.0

_2026-11-21_

### Minor Changes

- a1eb6ac: Add opt-in resource Activity with synced discussions, confirmed agent handoffs, evidence attachments, and revision-bound work outcomes.
- 2456a14: Keep collection views bounded by default with indexed queries, global summaries and resource-safe paging. Hold column-action refreshes until their writes finish, retain loaded views during reconciliation, and yield repeated background queries without delaying required reads. Batch native text metadata during bulk property saves, and reconcile unchanged extension notifications without repeatedly restarting installation.

  Support complete-record root projections and derived root conditions for record key indexes, retaining the same typed values in native and in-memory queries.

- 225fe6c: Show public and locally maintained extension sources, scope resource Activity to owning documents, and preserve grouped tree pagination.
- 3b41d41: Use shorter first-party extension identities while preserving historical commands, project data, saved views and encrypted sync streams.

  Remove extension-defined global CLI shortcuts and the `globalAliases` SDK option. Use publisher-qualified commands; historical namespace migration paths remain available.

- df5f690: Expose collection view filtering and title-field helpers without loading React components in extension commands.
- 3b50550: Show image thumbnails in data table columns, sub-group resource lists with children nested to any depth, and add tags to tree rows.
- c795b8f: Retain readonly account, performance and preference queries across webview recreation, cancel optional read memberships independently, persist accepted preference choices in order, and support controlled diff selection and tree-row observation lifetimes.
- 1dea002: Show a dot beside sessions with new replies or requests for input since the last visit. Resource extensions can define which changes count and use the same workbench indicator.
- bedb8ee: Reveal clipped dropdown captions in the shared tooltip and expose native scrollbar styles using the ScrollArea theme tokens.

  Render native resource choice groups with checked radio semantics.

  Keep keyboard-highlighted menu rows visible inside shared ScrollArea viewports.

### Patch Changes

- 71dcd5d: Keep dropdown choices inside their owning dialog so people can select command parameters.
- cca9b29: Keep background task lifecycle notices out of conversations, preserve OpenCode question choices and replies, and wait for harness readiness before sending an answer.
- 86bbbef: Keep sessions and navigation within reach: refresh session pins without waiting for unrelated resources, open resource and collection pages by dragging, reopen closed tabs, and preview complete shortcuts in open menus. Add project-tab settings actions, compact Cloud status, fix retained Home reads and editor toolbars, and show nonempty linked-resource groups with relationships discoverable from either end. Expose session links through a right panel menu that follows attached and floating sessions and hides when empty; keep session navigation focused on conversations and keep the Side launcher floating above Main. Deliver streaming refresh events immediately and hide empty chat attachment trays.
- 2d1a60a: Show batch upgrade progress and inline extension results, and combine overlapping workspace refreshes.
- 52c0bc9: Keep canceled queued messages out of chat, keep tool calls visible after steering, and show desktop startup and recovery actions in empty states.
- 013099f: Show each harness's own icon in every model selector again, including project defaults and parameter forms, and install extensions such as GitHub Copilot whose dependencies locate their own files through `__filename`.
- c2e7a01: Keep keyboard menu selection when layout moves a previously hovered item away from a stationary pointer.
- eb4d205: Keep stopped chat reading in place when visible content shrinks during a panel resize, and preserve automatic following across overlapping resize observations.
- 0145c2a: Export a controlled DashboardRenderer from @pstdio/ui/dashboard-renderer with caller-owned metric, chart, and table data, responsive drag and resize editing, layout modes, and popover settings.
- 41e5e87: Show Cloud only projects and outstanding deletion operations in the project picker. Offer separate confirmations for device cleanup and permanent Cloud deletion. The shared deletion dialog supports disabling confirmation until the user acknowledges a required option.
- cf78831: Keep project tabs usable after a view fails, and offer recovery when the desktop workbench stops.
- ccae1c5: Observe workspace files, expose Git-ignore decorations, and retain expanded tree rows while selection refreshes, and let extension commands use the host delete confirmation.
- a0fb3f5: Keep action errors local and dismissible, show system notices in the status bar, and represent workspace readiness in the conversation controls.
- e85a85b: Keep built-in collection views read-only in the view bar: saving edits to one creates a new view, and built-in tabs offer Duplicate instead of Rename and Delete.
- e89584c: Reduce repeated row-layout styling while streamed replies update. Shared theme rules emit static row geometry and token spacing once rather than serializing them on every streaming measurement.
- aae2818: Offer a separate Skill Browser through Coding onboarding with automatic selection, extension groups, parameter-based Info, and native workbench header controls above Settings in the footer, and narrow the settings modal with properly spaced navigation groups.
- 7308feb: Keep an open menu focused when a terminal finishes loading, so tab actions can complete.
- 2e61d22: Keep the selected model at the top of model selector lists and show the harness icon in the selector button.
- 225fe6c: Match fixed resource group headings to tree sections and configure the default Notes opener.
- fa0e4af: Add native action bars with saved item order and dock-aware layout, plus compact draggable status widgets with saved alignment.

## 0.47.0

_2026-11-12_

### Minor Changes

- f917d92: Support resource-group context menus and content-sized page dialogs with shared headers and form actions.
- dec410f: Add message actions, SDK support, and a CLI command to fork conversations through a selected agent reply.
- e92609e: Keep loaded tools and project state stable with scoped queries, shared editing and precise refresh lifetimes.
- 7516ff7: Let extensions display grouped resource lists with nested children and shared saved views.
- 29f08d1: Let extensions declare native conversations with immediate composers and scoped data, draft, and action bindings.
- 0edb970: Share declared Markdown sources live across devices with durable offline edits and transient cursors.
- f892128: Standardize themed charts on TanStack Charts with Carbon-based palettes and add a shared dependency Gantt chart.
- 0b9d542: Add a reusable keyframe timeline with grouped property tracks, full-height playhead scrubbing, frame snapping, context-menu keyframe actions, keyboard timing edits, a loop playback toggle, loop ranges, ruler pinch zoom and read-only marker review.
- 29f08d1: Add an optional native chat workspace hub binding for existing workspace/device selection, setup status and diff information. Reuse compact workspace menus, retain existing-session-only opening and keep global workspace creation separate. Resolve harness selection icons from their exact installed extension source and make attachment upload an accessible Paperclip action. Use messages-circle for Sessions extension/collection identity and message-circle for individual sessions and the bubble.

  Keep native authentication setup exclusive with empty content while preserving history and quiet discovery. Retain message-level fork explanations for unsupported local harnesses.

- 3658216: Add inline sparkline and bar-chart table cells with saved row-height choices.
- 39796d3: Expose reusable command form fields and dynamic options through the public UI package so extensions can render provider forms without depending on Workbench. Preserve Workbench's contextual defaults and field renderer API. Keep the selected panel open when a webview updates its page parameters. Preserve the acted-on resource's owner during shared mutation confirmation, and reveal new inline inputs in long trees.

  Keep sidebar drag targets inside their visible scroll viewport so virtualized rows cannot intercept moves into an empty header or footer.

  Load complete lazy folder contents after optimistic moves and retain expanded branches when a provider snapshot refreshes.

  Keep queued tree move previews on one provider snapshot, and report completion of startup extension registration.

- 39796d3: Let extensions browse workspace files, rename workspaces, review changes, read device capacity and retain native file, tree and terminal interactions through scoped host services.
- ce1af65: Load tree sections and child collections automatically while scrolling through bounded cursor pages.
- 121c013: Let extensions present single-view pages in host modals with scoped resources and parameters while preserving the current page. Numeric controls can follow an enabling boolean control without losing their value.

### Patch Changes

- 0c751e4: Increase subtle border contrast slightly in Prompt Light and Prompt Dark themes.
- 61473a4: Support extension-owned SVG icons and searchable full IDs with a Tool Case fallback while preserving servicing sources for unlisted downloads.

  Keep keyboard toggles on the extension list, constrain long identities beside actions, and warn with a fallback for invalid optional SVG icons while bounding asset reads and publication at 256 KiB.

- d205fee: Keep tooltip positioning layers from blocking nearby controls.
- 5c3b786: Allow extension commands to copy text results in the dashboard while preserving the browser's user gesture.
- 33e54fd: Resolve linked resources through their owners in batches and keep card badge activation separate from ticket gestures.
- adfdf60: Allow page scrolling through inline alerts and at the end of long alert messages.
- 70f26ed: Open and leave Sessions faster: tree rows whose data did not change no longer render again while the sidenav loads, and each row starts its context menu only when you first open it.
- 751dfb5: Preserve conversation following intent through virtual row measurements and hidden panels.
- d02b393: Pin React and React DOM dependencies and peer dependencies to exactly 19.2.4.
- 9e87db1: Focus new composers after their selecting menu restores focus.
- 8cf242e: Focus new-session chat inputs, show session skeletons during mount, narrow chat content, match user messages to workspace rounding, improve workspace and command-menu controls, and prevent sent-message entrance animations from replaying.
- 8184397: Load the requested Markdown editor while its document opens.
- 9f47beb: Keep document errors and recovery notices in a sticky footer without moving the editor's first line.
- bc02ae4: Allow paged tables and boards to request up to 500 rows per page, expose `initialPageSize` for paged boards, and keep kanban columns and lists fully mounted below 50 entries.
- c77c07a: Keep the Markdown editor in a lazy chunk so ticket content loads independently and failed editor downloads can recover.
- 14e4de7: Allow forking through an earlier agent reply while later work continues in the source conversation.
- 9f1605d: Close menus and popovers when their trigger is clicked again, including Auto Build activity, tab context menus, and controls with custom IDs.
- d55065f: Keep the navigation header inside Main and preserve embedded views when panels change sides.
- 29f08d1: Preserve native chat queue settings, session forks, optional working folders, remote device controls, authentication channels, workspace links and durable legacy draft transfer for independently installed Sessions views. Keep dependent command pickers open, focused and keyboard-accessible while their options refresh, and apply command destination-page hints only to their captured Main viewer. Preserve live, virtualized resource-argument search with accessible status and captured command context. Send large native chat events as bounded stream frames and publish them atomically without interrupting visible history or newer local work. Recover unacknowledged native drafts after immediate reload and preserve newer work across owner replacement.

  Expose the existing pure session message patch reducer through the SDK so backend native-chat providers can omit UI runtime dependencies, preserving the UI export and prompt animation identity.

- 29f08d1: Restore compact native chat model and inline parameter controls using shared UI components, retain empty conversation guidance, and suppress unavailable-harness feedback while draft selection is still initializing.
- 29f08d1: Keep accepted native chat input in prompt history while its queue receipt awaits canonical delivery.
- 403ed4c: Let installed extensions offer native terminal views with scoped workspace admission and presentation-owned PTY cleanup.
- 52b26bd: Keep chosen menu and navigation focus when a waiting composer becomes editable.
- afd5581: Organize the Canvas catalog by purpose and consolidate navigable examples into fewer frames; make in-frame navigation the default for Canvas authoring.
- f26039d: Restore focused title editing, reliable retained notes, bounded presence avatars, Cloud connection and preparation feedback, pending conversations, and native menus that preserve drafts across floating and attached presentation.
- 130625f: Increase Markdown H3 line height to match the other headings.
- 71d93da: Keep following new chat messages when a panel resizes, while preserving deliberate scrolling through earlier messages.
- 6f5315d: Open notes without reloading the project sidebar on each selection, while preserving resource-dependent document navigation updates. Show a document skeleton while notes and ticket documents load.

  Keep the live note editor open when its title changes, without re-reading the document.

- bb38760: Expand and collapse pages with children, such as Notes, from their own chevron without reopening the page.
- be2c584: Show which device runs a session beside its workspace, and show another device's queued messages read-only while you follow its session. `ChatPanel` gains `readOnlyQueue` to show the queue above `composerFallback`.
- f614716: Keep read-only queues readable without mutation controls while their conversation composer remains available.
- 4157ced: Keep shared Markdown typing responsive by batching background publication, distinguishing unchanged receipts from incoming edits, reusing source analysis, preserving input-owned undo groups, and avoiding unchanged workbench refreshes and inactive link-editor work.
- 248be6a: Honor declared group icons in resource lists, including the device monitor icon.
- 5022989: Keep document saving silent, ticket properties compact, and long dropdown values contained; hide empty review links.
- 8184397: Preserve terminal focus choices while loading the terminal engine on demand.
- 230a472: Show the selection actions toolbar when rows are selected in data tables that are not paged.
- 8184397: Reduce repeated theme initialization and overlap independent Git diff reads.
- c7a8149: Unify settings layouts, keep save and reset actions in the header, and protect unsaved settings when navigating or closing. Align Planner status and tag editors, group workflow and automation settings, and show visible loading skeletons.
- 671e777: Provide a shared icon and title header for popovers and use it for System errors.
- 8184397: Keep Markdown editor dependencies out of workbench startup until a document opens.
- 7a0f314: Resolve Lucide's `user-round-key` icon through the shared UI icon resolver by updating `lucide-react` to the version that includes it.

## 0.46.0

_2026-10-31_

### Minor Changes

- 2f9afd0: Keep themes steady across projects, share theme conversion, and add Prompt Contrast Light and Dark.
- 1d59445: Show closable tabs, page-scoped headers, compact tab cards with explicit creation actions, freely movable and pinnable tabs, and collection tab restoration across navigation.
- 856afcf: Keep retained workbenches isolated while switching between projects.
- 1a7f935: Add a shared dotted Canvas viewport with floating zoom controls, configurable scale limits, and shared navigation gestures.
- dd5f406: Add optional bounded table and board queries with indexed page navigation and aggregate counts.
- 85a84ff: Add a shared icon picker and persistent tree group icons, and use one row target for navigable branches.
- e68ddda: Open workspace files without diff computation, preload Monaco alongside file reads, save workspace edits explicitly, and keep compact file trees within their viewport.
- 714def5: Expose native harness account status and /login and /logout commands, with session setup states for missing harnesses and required sign-in.
- 17e518d: Add the `optionCard` layer style for bordered choices in dialogs. The card holding the checked radio takes the accent border.
- add1413: Add reusable outliner previews, persistent controls, multiselection, and keyboard reordering.
- 1d59445: Add interactive tool cards for empty panels.
- 4212050: Add a shortcut bubble with 2px corners, keyboard-selected tab outlines, accessible sequence separators, and arrow icons for shortcut keys.
- 1a7f935: Add a dependency timeline through its own package entry with shared Canvas navigation.

### Patch Changes

- 0c1d165: Avoid constructing Chakra's unused default theme system during UI startup and require Chakra 3.21 or newer for its theme entry point.
- b86f345: Add Home above Sessions, keep project navigation stable when entering and leaving tickets, place the mode return first in subnavigation content, and remove the desktop project breadcrumb button.
- 969d652: Give user chat messages a background that stands apart from the app background in imported VS Code themes such as Monokai and Dracula.
- 22ccce1: Show live steering messages immediately and restore rejected requests without unconfirmed delivery notices.
- 4a7e459: Allow cards to move between every board column and remove drag permission settings.
- f4f5498: Allow searchable menus to portal inside their owning dialog for accessible search and selection.
- b5d3e2c: Replace Storybook preview tooling with native Canvas composition and critical Playwright checks; limit visual verification guidance to critical risks; distribute UI Canvas as an optional extension with a working-with-Canvas skill and dependency-scoped frame startup.
- 422d8cb: Keep panel and fullscreen controls visible beside native window buttons on Linux and Windows.
- 2cd86db: Improve chat activity placement and Solarized contrast and tag colors.
- 85a84ff: Keep split frames fixed, respect focus choices, and remove the hidden-header hotspot.
- f389891: Reduce repeated label resolution and row layout during workbench interactions, and start the desktop metrics helper without loading unrelated CLI commands.
- 34f8998: Expose device-owned performance captures, recording exports, and Developer settings controls.
- 96be793: Hide dot-prefixed folders by default in the project folder picker and toggle them with Cmd/Ctrl+Shift+Period.
- 85a84ff: Scope Main tabs and choices to their page, preserve viewer context and safe history replay, and resolve declared breadcrumb icons.
- 3c60fb2: Show the active Workspaces page and tooltips for navigation actions.
- e3b8456: Move the performance meter and its details to the Prompt Studio Performance Monitoring extension, measure while that extension is loaded, remove the connection status badge, and keep status widget popover headers fixed with the scrollbar at the edge.
- ec3e14f: Keep card gestures owned by the nested control where the pointer press began.
- f874480: Hide command-controlled harness fields in run options and explain when to explore another implementation variant.
- fc61aec: Keep project switching and panel controls responsive, and preserve native performance sampling while a backend reply is pending.
- bf6b2d1: Use a 380 ms first-hover tooltip delay, show harness setting labels, reveal clipped tab titles, and keep full prompt history navigable while drafts are saved.
- 35a2ab0: Focus a terminal opened from a menu even when the closing menu returns focus to its trigger.
- 216b519: Bound ticket descriptions and use shared scrollbars in create dialogs.
- f5c5c4b: Keep variable alerts bounded with full-message copying and matching scrollbars, and prevent offline icon lookups from crashing the runtime.

## 0.45.0

_2026-10-22_

### Minor Changes

- 107c9e0: Add Windows drive selection to the folder picker and expose runtime drive discovery through the SDK.
- 9286f4a: Share harness controls and native resource actions with webviews and preserve popover keyboard focus.
- e7f8c90: Enforce independent mode panel permissions and share accessible panel controls across hosts.

### Patch Changes

- d15c674: Render sortable subnavigation lists by visible rows, show declared structure before loading contents, defer row menus and editor mounting, and return session launches before agent startup finishes while preserving requests for recovery.
- d10df43: Paths guessed from chat prose or inline code become links only when the host's `resolveResource` confirms them, and copied messages keep bubble text.
- 9cea817: Align project tab drop indicators, drag bounds, and label sizing with shared tabs, and keep the add button beside them.
- 09a3062: Dismiss open menus and popovers when clicking the desktop title bar.
- f70dd3f: Keep the bubble launcher ready for keyboard focus when its panel closes.
- 217a38b: Keep toast close buttons and actions clickable over the desktop title bar in macOS fullscreen.
- c2807ac: Show a reload action when the Markdown editor cannot download.
- db3783d: Show harness availability on Start and in sessions, surface harness issues through extension health indicators, preserve pending answers and confirmations, and keep outline action borders consistent.
- 63d2424: Update ticket properties immediately while changes save in the background.
- aad171f: Show streamed conversations when opening them while content keeps arriving.
- bf68de5: Keep system errors in a scrollable status-bar widget with a count tag, keep action failures local, and align compact ghost alert controls with semantic interaction colors.
- 07028df: Keep desktop and browser panel controls together at the right edge and separate Windows and Ubuntu window controls.
- 9a6b0d2: Open large Planner boards faster after a restart, show loading placeholders until views and field labels are ready, and keep visible navigation mounted during refreshes.
- d63201a: Show correct panel cursors and mirror Navigation controls with their placement.
- d63201a: Show filled panel insertion targets while preserving layout space.
- b838ba9: Render multiline parameter text at full width with its label above.
- 77fb351: Show web links in chat messages as bubbles with the site's icon when the host provides `resolveIcon`.

## 0.44.0

_2026-10-18_

### Minor Changes

- e0d2a76: Add resource-owned related tabs with mode-scoped panels, remembered closures, temporary automatic reveal, pin-on-drop retention, and qualified activity-ordered session queries
- bcb38f8: Add linked count badges and restore document breadcrumb ancestry through owner resource resolution.
- 6e404ed: Export the chat question form controls and state hook from `@pstdio/ui/chat-ui` so other views can ask questions with the same tabs and choices.
- ea4a560: Share resource actions across navigation, tabs, and breadcrumbs and add a searchable session picker with live status indicators.
- 452aeb8: Allow reordering saved views in Kanban boards and data tables with drag and keyboard controls.
- 7572b09: Repair extension logging, lifecycle events, webview context, test helpers, and notification snoozing; remove APIs deprecated in 0.43.1 with replacements listed in the extension API 0.2.0 migration guide.

### Patch Changes

- 8b1511f: Fix long user message collapsing with a taller borderless preview, a smooth fade above the solid footer, and shared scrolling for expanded messages.
- 56e1228: Keep typed folder paths when directory loading finishes.
- 25b1747: Keep Monaco code and diff editors in sync with the app color mode.
- cfcd7b9: Align menu labels and selection checkmarks while preserving hover and keyboard focus.
- 49f752b: Keep table rows still while statistics load so clicks open the intended resource.
- a86ca88: Bound chat responses within long turns, keep user context sticky during scrolling, and avoid redundant rich message updates.
- fb0c413: Show full tab titles on hover and keyboard focus.
- a08ac05: Fix ticket column scroll height, align scrollbars with the column edge, and retain card content while dragging.
- 3157d46: Let resource owners open claimed file paths and show resource bubbles in rich messages.
- e419d9d: Add virtual board rendering, complete move callbacks, and schema-only view refresh.
- d5acfdd: Keep the right-click menu on list rows that also show a tooltip.
- fc1a846: Remove resting borders from tabs and chat composers while preserving the input focus highlight, align main and side chat insets, and match the workspace shell to the selected tab background without a header gap.
- 45580fe: Preserve paragraph heading formatting across saved and synchronized notes.
- 1ec80dd: Keep startup waiting with progress and a 20-second notice, wait for cleanup on Quit, and hide project search below eight projects.
- 0325001: Add shared session rename, archive, and guarded deletion actions with synced navigation and public SDK support.
- 0a2adf3: Keep data table controls pinned while rows scroll and apply the selected theme to host terminals.
- 4b3c6cb: Place native extension controls in their Settings tab, save rapid edits in order, preserve status colors, and validate resource links against the enabled extension owner.
- c02abd6: Keep Escape available to cancel project tab drags while tooltips are visible.

## 0.43.1

_2026-10-13_

### Patch Changes

- 18bc9e9: Use extra-thin shared scrollbars in view tabs, filter rows, and filter menus.
- 44c59ca: Focus the chat composer when it unlocks after a send, autofocus, or queued request selection, without taking focus from another text field.
- ca8b132: Center chat content at a maximum width and keep the scrollbar at the pane edge.

## 0.43.0

_2026-10-12_

### Minor Changes

- 55e486d: Add a standalone collection filter control with editable criteria on one borderless row.
- f0b78fc: Keep ticket drafts and attachments, remember the selected create action, align modal controls, preserve filter pickers, and keep settings Save controls visible.
- abff397: Add shared motion for tree reveals, panels, floating launchers, and newly streamed text with reduced motion support.

### Patch Changes

- bb22a31: Show follow-up messages in the queue immediately while they are being sent.
- 50dc299: Add searchable nested Notes with uniquely named folders, immediate creation, first-save titles stored in Markdown front matter, persistent subtree dragging, tab actions, and deletion-safe refreshes, confirmed deletion and optimistic rename and removal, hide Workspaces by default, keep nested context menus beside their items, and reduce sidenav footer spacing.
- d495d76: Remove the browser focus outline around scrollable panels.
- f0b78fc: Restore composer focus after delayed re-enabling.
- 6db7df4: Draw every row of virtual lists, such as trees, after their page is hidden and shown again, and on first mount.
- f822341: Wrap chat table cells by default and hide row numbers.
- 775e88f: Open terminal hyperlinks printed by agent CLIs on Ctrl-click or Cmd-click, like plain URLs.
- bbeb2fc: Show tooltips next to triggers that set their own id, such as the chat question steps, instead of the top-left corner.

## 0.42.0

_2026-10-10_

### Minor Changes

- 184548f: Expose the shared collection view header and filters; let extensions manage project saved views.
- c42bf30: Add persisted Sidenav groups with inline names, drag-and-drop membership, rename/remove group actions, and anchored Help and nested Hide/show items menus.
- 73ed54c: Add complete queued request editing with recovery after dispatch and notices that clear on draft edits, atomic combining, native steering contracts, and spaced delete icon buttons; hide unsupported send-now targets and isolate packaged migration extraction between hosts.
- 59dbcbb: Expose owner-handled resource drops with immediate previews and placement feedback, preserve identities and scopes within sortable navigation, and show selected panel resources and their actions in breadcrumbs, and support confirmed resource removals and optimistic renames across host UI surfaces, and retain loaded tab titles and actions during refresh.

### Patch Changes

- 510c87b: Keep optional markdown editors behind their lazy imports in kanban and parameter controls.
- 6fef4ca: Reduce repeated chat rendering and scrollbar style work during streaming.
- c7713f3: Show assigned shortcuts under extension names, add main navigation and creation defaults with matching command palette hints, let idle navigation labels use the space released by hidden actions, and avoid unused schema snapshot extraction at startup.
- cdf7e0a: Let React batch virtualized row measurements to prevent flushSync console errors when sending messages.
- 510c87b: Support full-screen palettes with optional search autofocus for mobile navigation.
- c2f0c1a: Fix shortcut key spacing and invert keys inside tooltips.
- ad6d9bd: Give floating panel webviews a usable viewport.

## 0.41.0

_2026-10-08_

### Minor Changes

- bd5df55: Boards and data tables, including built-in Workspaces, share search, a value-first filter picker with shared Value panels, full-width Apply filter buttons, persistent multiselect selection and footer actions, readable editable bubbles, compact icons and checkboxes, advanced AND/OR bubbles, boolean predicates, one sort in Display, and project-scoped saved views with layers-plus creation and grouped context actions; collections use one toolbar Filter action and show feedback when filters hide every item and no columns or group rows remain visible and data tables use pagination without a filtered-row summary; popovers stay anchored, use subtle borders, and avoid separator overflow; filter pickers are taller and constrain their height to the viewport, date editors use one exact-date Value field, scalar filter panels use full-width parameter fields and borderless text bubbles, view menus omit default actions, and columns can disable filtering, including Workspaces Diff.
- bd5df55: `@pstdio/ui` removes `FilterMenu`, `MANUAL_ORDERING`, `buildOrderingOptions`, `sanitizeFilters`, `sanitizeSettings`, `KanbanRendererFilterState`, `KanbanRendererOrdering`, `SortDirection`, and the data table `defaultHiddenColumns` and `defaultShowStats` props in favor of the view bar, view sorts, and `defaultSettings`; `@pstdio/workbench` drops the same kanban types and the data table column `defaultHidden` and `defaultShowStats` options.
- 3d8fcbd: Expose native harness commands, slash completion, and provider-owned composer tags with status indicators and actions.
- e47a873: Add movable workbench tabs, subtle panel drop feedback, grouped context actions, destination-aware Add, layout reset, and session rename while preserving live views and page ownership.
- 1ff0825: Open chat file references through canonical document routes with source positions and workspace file links.
- 576eb55: Hosts can save the chosen theme outside browser storage: `ThemePreferenceProvider` accepts `storage`, and `Workbench` and `WorkbenchThemeProvider` accept `themeStorage`. `useThemePreference()` reports `pendingThemePreference` while a chosen extension theme loads.

### Patch Changes

- 3d8fcbd: Preserve message drafts while sequential questions and one-click plan decisions take over the composer.
- c42c4d0: `ChatInput` no longer reports its seed through `onChange`, and adopts `defaultState` only when its text differs from the editor, so hosts can pass their live draft.
- 24916e8: Fix Codex async questions, clickable summaries with answers below long questions, and local image previews in chat.
- 6f20714: Allow board panning and easier edge scrolling while dragging Kanban cards.
- 70fd7a3: Update KaTeX to 0.19 so equation rendering no longer reads render options from a polluted object prototype.
- 2bf353b: Add size tokens for the performance meter and the `mono/3XL/semibold` text style.
- ba05dcb: Add a ghost connection indicator and saved widget dragging and keyboard ordering in the status bar.
- 122103b: Theme previews no longer save the previewed theme, the palette preserves the highlighted entry while themes load and reports only real highlight changes, and read-only date controls show their value in the viewer's time zone.
- d20bd9a: Keep a selection field's label visible when its selected values are long; the value now truncates in its button.
- 092a063: Add `HostStorageProvider` for saved tree customizations and kanban board state; it replaces `KanbanRendererStorageProvider`.
- 7691e04: Share one terminal session contract and one contribution id rule: the SDK exports `contributionRefId`, `commandRefId` and the renderer terminal types, and `@pstdio/ui`, `@pstdio/workbench` and the host use them instead of copies.
- 558ea66: Restore session navigation resource menus and keyboard menu activation.
- bb62889: Report command failures once at the UI action that started them.
- 3d8fcbd: Hide attachments during question takeover and advance first radio answers while preserving keyboard focus.
- 0a558d6: Allow editing every board view while keeping at least one view per board.
- 4b23942: Show open panel toggles and other pressed controls as selected in color themes that set a background but no selection color.
- 7e0a388: Restore composer focus after submission when the parent finishes reenabling the editor.
- b64d71e: Clear the chat composer as soon as a message is sent.
- 51b102b: Show Codex clarification questions in the shared composer and deliver correlated answers or Skip to the live run.
- f130437: Add a `mono/S` text style for code in reading views.

## 0.40.0

_2026-10-02_

### Patch Changes

- 20353d8: Fix panel menus to reopen attached when space allows, float in panels 580 px wide or narrower, and size floating menus to their content.
- a7997c0: Let a person skip an agent's question, and offer free text as an "Other" choice so a single-choice question answers with one value.
- ec042b3: Keep the chat work timer anchored to the current agent run across navigation and reloads.

## 0.39.0

_2026-09-30_

### Minor Changes

- c223ff9: Add native view toolbar actions and command-backed parameter choices.
- c2992ff: Share saved board views and defaults across project clients and agents.
- 5208194: Add Sidenav levels for pages, keep header rows and pinned rows visible inside levels, and give Notes and Sessions their own lists.

### Patch Changes

- 8391ef1: Fix Markdown image insertion after fast keyboard selection.
- 6a29e3c: Show numbers of 100 and above in full in chat and Markdown numbered lists.
- 5208194: Scroll long right-click menus, such as Sidenav customization, inside the window.
- 5208194: Show where a dragged Sidenav row lands, including after the last row of a group or header, tint a group the row drops into, let rows be dragged out behind a group, and keep an emptied header or footer as a drop target.
- 2566264: Shrink crowded closable tabs before scrolling, keep other tabs at their content width, and keep panel tab dragging within its row.

## 0.38.0

_2026-09-29_

## 0.37.0

_2026-09-29_

### Minor Changes

- b9791ba: Chat problems appear in the conversation instead of banners, a message that cannot be sent stays in the conversation as "Not sent", and Retry is offered only for temporary failures. `@pstdio/ui` adds `AlertMessage` `onClose`, `ChatPanel` `conversationNotices`, and the `delivery: "unsent"` message state.
- d0b80f6: Add declared clipboard writes and a shared CopyButton for extension drafts.
- 4c5c343: Add Upgrade all and per-row Upgrade buttons to extension settings, add a drop zone that copies an extension folder into .pstdio/extensions, show Reload with source-fix advice for local extensions, offer Copy error and Upgrade on load errors, and make Reload act on the requesting project's source and report the real validation error.

### Patch Changes

- 99c3471: A short conversation shows at once instead of blanking for a few frames, so a new session's first message no longer flickers.
- d0b80f6: Keep controls Apply clear of the side panel button and save edited numbers on blur.

## 0.36.1

_2026-09-28_

## 0.36.0

_2026-09-28_

### Minor Changes

- 8012028: Open one folder per project and resolve files and sessions through Git-optional workspace providers.
- eca8486: Show workspace lists with five default columns, hidden statistics, readable badges and dates, and breadcrumb icons that match each workspace.

### Patch Changes

- 86d807d: Bound view reads, propagate cancellation, and refresh only declared data dependencies while retaining loaded content.
- 03b1b50: Align the open project folder dialog with the latest design.

## 0.35.0

_2026-09-26_

### Patch Changes

- 446835a: Persist saved kanban views across desktop restarts using host storage.
- 6d9346a: Restore Nx build cache hits and cache prebuilt Monaco assets.
- dccf04c: Load the Onest semibold font weight and draw keyboard key borders with the default border color.
- b893c60: Show provider icons and trailing selection checks, disable inactive choices, and reveal help from compact information icons.
- 9e4563d: Build browser libraries with the production React runtime regardless of the local development environment.
- 1019654: Build Monaco and its workers once and ship them with @pstdio/ui, so apps no longer bundle Monaco on every build.
- f585ab6: Build published type declarations with rolldown-plugin-dts, cutting type build time from about 38 seconds to under 5 seconds.
- 8bf80ba: Add workspace APIs and provider-based creation while preserving existing extension contracts during staged releases.
- ffe4aa8: Fix native desktop runtime lifetime, extension loading and refresh, live table menus, and harness paths; defer diff and chart loading to speed up startup.
- 3c08334: Build with Vite 8 (Rolldown), which cuts a cold monorepo build to about 30 seconds.

## 0.26.0

_2026-09-25_

### Minor Changes

- abfc912: Breaking: import ResourceActivityFeed and its types from @pstdio/ui/rich-text instead of @pstdio/ui, next to the editor it renders with
- 0f306e6: Recall recent chat prompts with Arrow Up and Arrow Down, including while a response is processing.
- abfc912: Breaking: import ParamEditor, its inputs, and its types from @pstdio/ui/param-editor instead of @pstdio/ui, so the root entry no longer pulls the markdown editor

### Patch Changes

- 79c601e: Keep the Markdown selection toolbar beside the selection when scrolling and hidden during drags, and preserve native quote editing and line breaks when loading and saving Markdown.
- 6e13c87: Keep overflowing chat tool call titles on a single line.
- 5ed7348: Fix TSX file previews, keep editor popovers visible, and open terminal URLs with Ctrl-click or Cmd-click.
- Updated internal dependencies: `@pstdio/sdk@0.25.0`

## 0.25.0

_2026-09-14_

### Minor Changes

- d0558a0: add a resource activity feed with compact and attention states

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.24.1`

## 0.24.2

_2026-09-10_

### Patch Changes

- d35577e: Preserve each project's last page when switching desktop tabs and allow drag and keyboard tab reordering.
- 8811178: Polish the macOS icon and title bar and connect desktop menus to workbench commands.
- 7f73b0a: Queue replies during active sessions and preserve failed drafts and accepted messages across refresh.
- 7f73b0a: Remove automatic row menu chevrons while preserving menu access and explicit actions.
- Updated internal dependencies: `@pstdio/sdk@0.24.0`

## 0.24.1

_2026-09-09_

### Patch Changes

- 07a641c: Keep the ticket context when opening workspace files, block sending a message without a model, merge harness run defaults into the default model setting, and return to the ticket body when the open ticket file is deleted.

## 0.24.0

_2026-09-09_

### Minor Changes

- 4f1e548: Add responsive split layouts and landing page recipes for downloads, tool examples, and building blocks
- 8418ab0: Render workbench panels as rounded cards with grip separators that show a bar on hover, and make the activity bar, header row, and status bar flat.

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.23.0`

## 0.23.0

_2026-09-08_

### Minor Changes

- 14692cc: Add persistent desktop project tabs beside native window controls.

### Patch Changes

- 62918f4: Restore portable ListRow type declarations in UI package builds.
- 94943a0: Improve contrast for muted light text and destructive button states to match Pencil.
- 94943a0: Load code editor assets when an editor opens so workbench startup stays responsive.
- Updated internal dependencies: `@pstdio/sdk@0.22.1`

## 0.22.0

_2026-09-07_

### Minor Changes

- 19ee208: Make grouped collection displays and board rules extension-owned instead of workspace and status special cases.
- 99d8075: Revise workbench composition, package delivery, navigation, typed controls, and placement lifecycle across the extension API.
- 99d8075: Replace Extension Lab with five complete showcases and support mode themes and chrome.
- 99d8075: Unify Core and extension view authoring, compose Sidenav placements as vertical sections, move Lab and Tickets onto canonical page navigation, hide template settings without a provider, keep new tabs at the right edge, and render one tab status glyph.

### Patch Changes

- c84459e: Keep the workbench visible when a stored extension theme is unavailable
- 41e1e8f: Show resource actions on tree rows while preserving file selection and workspace permissions.
- 8e003d4: Replace the Ticket board settings panel with state commands on each ticket status
- 92c0967: Preserve untouched Markdown source and let users wrap table rows.
- Updated internal dependencies: `@pstdio/sdk@0.22.0`

## 0.21.0

_2026-08-27_

### Minor Changes

- 5329cb7: Replace overlapping extension UI contracts with alpha.4 views, placements, navigation, and shared workflow statuses.

### Patch Changes

- 24fcc75: Fix PS-296 workspace, terminal, shortcut, chat tool, and skill ownership regressions.

## 0.20.1

_2026-08-24_

### Patch Changes

- dd7fa91: Support extension command file parameters through the parameter editor, workbench upload preparation, and command-scoped API storage.
- 88e89b2: Add workspace file browsing, stable Monaco editing, file and folder actions, drag-to-move entries, file icons, live change badges, current and fork-point Changes views, and macOS Finder reveal.

## 0.20.0

_2026-08-21_

### Minor Changes

- 76b5f72: Add editable rich Markdown tables and native heading navigation.

### Patch Changes

- b0457fc: Keep editor focus and selection across saves: the markdown editor no longer reports the initial content import as an edit, saves of unchanged content are skipped, refresh events during a save are treated as self-invalidation, and a reload only remounts the editor when the content actually changed.
- b0457fc: Fix ticket view UX: enum dropdowns are portaled so panels no longer clip them, tree node resources share the host's canonical URIs so reopening a ticket from the sidenav keeps its properties menu, navigation entries render above the active resource's tree, and reopened documents mount from a content cache instead of a spinner.

## 0.19.0

_2026-08-13_

### Minor Changes

- 5e57bf7: Rebuild the tag editor as flat hairline rows with a combined colour/icon swatch, an appearance popover carrying status ring and level bar glyphs from the new prompt-studio-icons font, inline renaming of tag definitions, a shared segmented control, and one header save bar per settings screen that marks unsaved edits and offers Reset

### Patch Changes

- 0a529ad: update Mermaid to 11.16.1 to resolve security vulnerabilities
- 8ef2814: Render Codex Shell commands in timeline titles with output-only disclosures
- b4daee0: Show an Add view tooltip in Kanban and data-table headers.
- 0665a9a: Keep active chat turns sticky and preserve live follow-up order
- 9bfcaf1: Build every command parameter form from param editor rows so ticket actions like refine and break into sub-tickets match the run attempt form
- c9fffc3: Keep run parameter menus interactive above dialogs and add icon-aware searchable grouped selections to the standard editor layout
- b66ef5d: Add Mod+Enter accept shortcuts to modal submit actions.
- 6603da2: Show the latest workspace session status on ticket cards and open that session in the Side Panel from the workspace badge indicator
- 8d1b072: Show Panel icons in tab dropdowns and on added Sub Panel tabs; render data tables instantly with a skeleton while the first query loads
- 0818856: Harden DeleteConfirmationModal (portal, explicit-only dismissal), add a tabs tray variant, and pin the switch track radius against Chakra's default merge.

## 0.18.0

_2026-08-04_

### Minor Changes

- 5069240: Add a generated Prompt Studio icon font with CSS mappings.

### Patch Changes

- 225af02: Refine DataTable analytics and selection presentation
- 053867b: Add complete parameter editor parity and preload file renderers for reliable document startup.
- 225af02: Improve DataTable display settings with persistent visibility controls and borderless search

## 0.17.0

_2026-07-28_

### Minor Changes

- 488d0cb: Add vertical split resizing, persistent Secondary Panel state, and terminal tab restoration
- 7e9c33b: Add a first-class workbench data table renderer for modules and extensions
- 43a57b9: Rename the data renderer API to kanban renderer and adopt the saved-view Kanban design.
- 39de767: Restore ticket interactions and settings, add renderer-owned create forms, and refresh local extension modes.
- 336b8be: Place resource actions beside rows and selected breadcrumbs
- da4ea62: Rename Sidebar to Sidenav and add persistent Sidenav visibility and ordering
- 9c5337a: add independently attachable menus to every workbench panel
- d5455b0: Render create forms from the full param vocabulary and the resource's own editable attributes: add markdown and files field types, localize field and chrome copy, and reject unsupported param types instead of dropping them.
- 0e8df32: Add composable Panel tabs and shared add-panel discovery.
- 5141b36: Migrate the chat UI to the latest design system. Sync the dark-mode neutral and status-border color tokens (and a new `bg.elevated`) to the Pencil source of truth and make the primary accent mode-independent; rebuild the composer so the model, attach, and send controls share one 28px row with the editor; move the workspace hub to wrap the composer with the workspace selector, an open-workspace icon action, and ready/setting-up/failed states; replace the "Working…" label with an elapsed-run-time indicator; and add a `ConversationBrowse` scrubber. Breaking: `ChatPanel`/`ChatInput` drop the `repoMenu` prop and `ChatWorkspaceHub` replaces `changesLabel` with `workspaceControl`.

### Patch Changes

- f0c6bbf: Fix OpenCode skill status guidance and interactive question responses
- 7e9c33b: Add configurable sticky column statistics and described headers to DataTable
- aaf9e96: Match the canonical desktop workbench geometry and migrate layout contracts to Region terminology
- 7e9c33b: Improve chat transcript rendering, queued follow-up display, and DataTable interactions.
- ac90b19: Put navigation history, breadcrumbs, and region controls in persistent Nav Chrome
- 8f4b5f8: Hide pinned infrastructure tabs from tab visibility menus.
- 7e9c33b: Add DataTable renderers for Param Editor-backed JSON, theme-aware color scales, categorical colors, and visualization palettes

## 0.16.0

_2026-07-09_

### Minor Changes

- bdfaf8d: Add a native workbench `controls` render surface: extensions contribute command-backed control panels (query/update/apply/reset) that render through the @pstdio/ui ParamEditor, and the check/metadata pipeline threads `controls` records end to end. ParamEditor also gains range, segmented, action, anchor-grid, vector, and file-drop inputs under `param-editor/inputs`.
- bdfaf8d: Add a serializable `resource` ParamEditor type that renders resource references as tags, editable (dropdown) or view-only, where a chip can open an external link, open a host resource, or copy text to the clipboard.
- bdfaf8d: Remove notices screen and tighten foundation UI styling
- bdfaf8d: Feature-slice @pstdio/ui: add ./diff, ./data-renderer, ./mermaid and ./terminal subpath entries, declare sideEffects for tree-shaking, fold the terminal UI into @pstdio/ui, and move the heavy features (diff, data-renderer, mermaid, code editor) out of the root barrel into their subpaths.
- 879312c: Add a React xterm.js terminal surface (shipped as `@pstdio/ui/terminal`): a high-level `<Terminal />` component plus a lower-level `useTerminalSession` hook for advanced webviews, consuming the `terminal.session` bridge surface.

  Update planner extension button variants for the current Chakra UI recipe surface.

### Patch Changes

- bdfaf8d: Use the standard border color for activity timeline lines.
- bdfaf8d: Close the param editor color picker when its color input receives focus.
- bdfaf8d: Normalize input interaction borders
- 9125672: Fix the diff viewer scrolling wildly when opening a file further down the changed-files tree
- 5e63fa7: Add a copy file path action to diff card headers.
- bdfaf8d: Add inset spacing to data renderer filter menu groups.
- bdfaf8d: Add a number badge variant for count indicators
- 9b18789: Add host-owned workbench terminal tabs with workspace-scoped PTY sessions, workspace-only terminal chrome, faster terminal first paint, and Extension Lab cleanup that opens host terminals instead of rendering its own xterm route.
- bdfaf8d: Refine tree navigation row spacing
- bdfaf8d: Tighten UI component density and variants
- bdfaf8d: Use app hover and active backgrounds for row items
- bdfaf8d: Update pst dark border token
- bdfaf8d: Use square full-width rows for dropdown menu items
- bdfaf8d: Update pst dark theme surface and border defaults.
- dcd55b6: Make Knip dependency and export checks actionable
- 4cb3f17: Stop the chat panel from blanking and remounting on follow-up submit. The session messages hook now preserves the rendered conversation across same-session reconnects, and the message animation hook is StrictMode-safe so the optimistic fade-in doesn't get silently dropped.
- bdfaf8d: Refine ParamEditor inspector layout and UI token styling
- 4cb3f17: Preserve chat scroll position while follow-up sessions reconnect.
- bdfaf8d: Add a full-width ListRow variant for square command palette, project switcher, and searchable menu rows.
- bdfaf8d: Polish UI input surfaces and panel gallery
- bdfaf8d: Use xs radius for activity feed articles
- 9b18789: Terminal now fills its panel instead of overflowing it, autofocuses when opened, and renders the app's slim overlay scrollbar instead of xterm's wide native gutter.
- bdfaf8d: Update pst light preset tokens
- bdfaf8d: Fix ParamEditor color picker blur and input text sizing
- bdfaf8d: Polish diff filter, chat input focus, and ParamEditor group header selected states.

## 0.15.0

_2026-06-28_

### Minor Changes

- aec472d: Add durable notification center and inbox workflows.

### Patch Changes

- 21d7d58: Give data renderer board column headers a consistent height regardless of whether they have action buttons, and remove the gap between the header and its cards
- aec472d: Fix notification review actions, extension attribution, and merge completion handling.
- 21d7d58: Data renderer: group rows whose status was removed under the "no status" column instead of a stranded orphan column
- 7c50105: Render Mermaid diagrams with the active app theme
- 56fd893: Share searchable modal chrome across dashboard overlays
- 21d7d58: Use small default buttons, xs input radii, and flat xs-radius session bubbles.
- 21d7d58: Align dashboard sidebar sizing and remove disabled button hover styling.
- 02a9000: Align data renderer filter menu styling, overlay radii, and workspace list context menus.
- 21d7d58: Use compact chat input corners and hide empty attachment tray.
- 21d7d58: Reduce sidebar project menu button sizing.
- 21d7d58: Tighten described list row spacing
- 02a9000: Use the xs border radius for menu surfaces to match popovers.
- 56fd893: Set tooltip border radius to xs.
- 56fd893: Use list rows in the diff viewer options menu
- 907869e: Markdown editor now respects user font scaling (45rem content column) and applies live markdown shortcuts while editing.
- 21d7d58: Keep portalled searchable menus above dialog overlays.
- 149410f: Differentiate single and multi-select tag controls.
- 02a9000: Keep scrollbars above layered row content
- 21d7d58: Sidebar project control is now two standard sm ghost buttons: the project label activates project mode, and a chevrons-up-down affordance opens the project selector.
- 21d7d58: Remove shadow styling in favor of border highlights
- 56fd893: Make data renderer filters checkbox multi-select and selected dropdown rows use checkmarks.
- 02a9000: Render tree empty states as compact placeholder rows.
- 21d7d58: TreeList customization is now explicit: sections and rows opt in to the hide/show menu via canHide (off by default), and the menu builder accepts header/body/footer regions. Categories, header/footer rows, and opted-in top-level body rows (e.g. a "Tickets" nav entry) are hideable; leaf sub-items never are. Adds filterVisibleNodes for flat header/footer lists.
- 21d7d58: Tune theme + data renderer styling (xs button radius, 2xs modal + menu radius, bordered command palette, no modal shadow, modals clipped with overflow hidden, xs card radius, smaller board column title) and show eye/eye-off plus the item icon (and a separated reset row) in the tree and tab visibility menus
- 21d7d58: Hide empty tree and tab visibility menus
- 21d7d58: Show data renderer sorting as Sort by with directional A-Z/Z-A icons, and list dashboard workspaces oldest-first by default.

## 0.14.0

_2026-06-23_

### Minor Changes

- 30a514e: Remove obsolete chat agent runtime types from the UI package, narrow `SessionMessagePart` to the canonical API contract shape, and expose UI-only alerts through `ChatMessagePart`.

  Downstream chat-ui consumers that previously rendered alert parts from `SessionMessagePart[]` should type those rendered parts as `ChatMessagePart[]` instead.

  Use a repo-level Bun test preload for Lexical peer packages so `@lexical/markdown` initializes deterministically during validation.

### Patch Changes

- 7d4e231: Render shortcut modifier indicators with user-facing labels.
- 36487b3: Fix primary button text color in light and dark modes.
- 0ca1dca: Fix session attachments: agents now read images as images (extension-correct path), image previews render on sent messages, attachment bubbles sit inside the chat input, draft removal works, and conversation loading no longer crashes on sparse message patches.
- aa22c92: Show old and new image previews in workspace diffs.
- 7dee8b3: Improve Mermaid diagram preview controls and PNG export.
- cc229d5: Persist manual ticket ordering after planner board drag-and-drop.
- 7dee8b3: Harden the Mermaid renderer: switch to `antiscript` security level, repair the SVG XML so HTML labels render in `<img>`, and keep the fullscreen diagram inside the surface.
- 36487b3: Use outline and primary button variants instead of solid buttons.
- aa22c92: Limit image diff preview payloads, ignore invalid image preview sources, and map image files to the Seti image icon.
- 0ca1dca: Add prototype session attachments across CLI, dashboard, API queueing, and harness dispatch.
- 7d4e231: Standardize workbench shortcut defaults around safe cross-platform chords; the command palette now opens with `Mod+K`, and the extension runtime warns when contributions use browser, OS, or developer-tool reserved chords.
- 7a0f4e1: Fix chat session chrome and modal overlay regressions.
- 94a7c37: Fall back to a default theme when the stored theme preference is an unknown legacy id, instead of leaving the app blank waiting for it to register.
- 122d117: Bundle the internal file-type helper into the UI package.

## 0.13.0

_2026-06-17_

### Minor Changes

- d8383a9: Extensions can contribute file icon themes that render in workbench file trees. New `pstdio-base-themes` extension ships Monokai, Solarized Light/Dark, Dracula, and the Seti file icon theme (the default for file trees); appearance themes/icons were removed from `extension-lab`. The theme picker now groups entries by light/dark.

### Patch Changes

- d8383a9: Improve recent sessions start page rows.
- d8383a9: Fix nested buttons in rows with inline actions
- d8383a9: Preserve selected extension themes after refresh
- d5cbc8f: Preserve extension user data: a missing source no longer prunes a data-bearing install, the instance foreign keys now restrict instead of cascade, and uninstall keeps data by default with an explicit opt-in to delete it.
- d8383a9: Align default dark badge surfaces with backgrounds
- d8383a9: Align chat, diff, avatar, badge, tag, and Monaco editor colors with active theme tokens.

## 0.12.2

_2026-06-16_

### Patch Changes

- 2cbc762: Refine workbench theme chrome and session bubble borders.
- 2cbc762: Show workspace badges for data-renderer display properties.

## 0.12.1

_2026-06-15_

### Patch Changes

- 5f60df8: Fix editable data renderer tag menus and clear selection handling.
- 5f60df8: Fix planner ticket sidebar sections, board actions, workspace menus, placeholders, and diff badges.
- 5f60df8: Allow data renderer badges to edit enum properties.
- 5f60df8: Avoid bundling unused dashboard icons and fix menu item ARIA roles

## 0.12.0

_2026-06-14_

### Minor Changes

- 989ffbe: Show linked workspace badges with diff totals on ticket board cards.

## 0.11.0

_2026-06-11_

### Minor Changes

- fcc68a9: Show ticket tag and status icons on cards (tinted icon instead of a colored badge background) and make those icons editable from the tag and status settings panels.
- fcc68a9: TreeList gains a back-of-tree right-click customization menu (`backgroundContextActions`) and a per-node `canHide` opt-out for hiding/showing tree entries.
- 0eb5c57: Make TagSettingsPanel host-controlled so planner extension views own React Query loading, saving, and cache invalidation.

### Patch Changes

- fcc68a9: Make extra small buttons shorter.
- fcc68a9: Render read-only param editor values as property rows.
- fcc68a9: Move planner-owned translations into the planner extension and capitalize Harness terminology.
- fcc68a9: Match light panel backgrounds to the default background
- fcc68a9: Add resource-aware context menus for tree rows.
- fcc68a9: Add agent-focused Storybook documentation for UI usage.
- fcc68a9: Keep data renderer list tags and group expansion state consistent

## 0.10.0

_2026-06-09_

### Minor Changes

- ca7222b: Upgrade data renderers with schema-driven attributes, live option colors, custom empty states, list grouping controls, row actions, and dashboard bridges for extension-backed boards.
- e887758: TagSettingsPanel now loads and saves through react-query; consumers must render it inside a QueryClientProvider and pass a `queryKey`.
- ca7222b: Rename the status option editor to a generic tag editor
- ca7222b: Add ticketless and default workspace flows, workspace status automation settings, worktree setup helpers, and CLI/API create and delete support.

### Patch Changes

- ca7222b: Add editable size variants to the UI theme.
- 6de1f50: Add a shared workbench extension host for testbench previews.
- e887758: Simplify diff viewer empty and loading states.
- 967c041: Fix large diff file tree navigation alignment
- 6f35233: Add a command palette resource provider API: extensions contribute dynamic, searchable palette results via a queryCommand instead of static command entries.
- ca7222b: Clean up data renderer live option refresh handling
- e887758: Improve dark mode command palette hover contrast.
- 900909c: Make session navigation pick the active or latest session and render static breadcrumbs as non-clickable.
- 6f35233: Align dark panel background with primary background.
- e887758: Keep command palette hover and keyboard selection to one active row.
- e887758: Tickets: add multiple editable files per ticket, shown in a Files tree in the main-left panel beside the editor (create/delete/select, with file selection coordinated over the extension command feed), and make the per-status board actions (create ticket / drag in / drag out / archive all) configurable from the ticket status settings. `TagSettingsPanel` now forwards `actionOptions`/`actionsColumnLabel` to the underlying editor.
- ca7222b: Fix workspace visibility, ticket creation, and settings panel regressions
- ca7222b: Move the dashboard onto the workbench runtime with project navigation, sessions, settings, workspace detail views, command palette actions, and persisted panel state.
- ca7222b: Polish command palette focus colors, sidebar tree reloads, diff loading states, resource icons, side-panel onboarding, shared control behavior, and extension lab layout styling.

## 0.9.0

_2026-06-01_

### Minor Changes

- f6ec9d8: Replace the ticket-shaped data renderer with a declarative, schema-driven attribute system (enum/enum-multi/string/date/number/user) whose options can be reactive sources, migrate the workbench data views and persisted store state to it, and drop saved views/favorites.
- f6ec9d8: Move the bundled Monokai theme into extension lab and map VS Code / extension theme tokens into workbench app tokens.
- f6ec9d8: Move workspace status management into the workspace automations extension with a shared status option editor (icon/color picking).

### Patch Changes

- f6ec9d8: Add the core tickets extension with bundled ticket skills and templates.
- f6ec9d8: Introduce the dashboard workbench: project selection/creation/switching, workspace and session views, date-grouped session sidebar, breadcrumb trail, workspaces board, changes/checks panels (with binary/image diff placeholders), command palette and keyboard shortcuts, help menu, in-workbench project settings including per-attempt-status icons, a host-owned toast viewport, and persisted tree/panel/last-resource state.
- f6ec9d8: Improve data renderer list group counts, expansion toggles, and drop targets.
- 9b84ce8: Run Chakra type generation before building the UI package.
- f6ec9d8: Improve shared UI controls: command palette keyboard navigation and focus, arrow-key navigation for tree lists, anchored chat input, breadcrumb separator spacing, and extension SDK authoring types.

## 0.8.0

_2026-05-20_

### Minor Changes

- e03b790: Rename `TicketsWorkspace` → `DataRenderer` and align all related symbols/files with the data-renderer abstraction. Component renames: `TicketsWorkspace`/`TicketBoard`/`TicketList`/`TicketCard` → `DataRenderer`/`DataRendererBoard`/`DataRendererList`/`DataRendererCard`. Type renames: `WorkspaceTicket`/`WorkspaceSettings`/`WorkspaceTagDefinition`/`WorkspaceOption`/`WorkspaceFilterCategory`/`FilterState`/etc → `DataRendererRow`/`DataRendererSettings`/`DataRendererTagDefinition`/`DataRendererOption`/`DataRendererFilterCategory`/`DataRendererFilterState`/etc. Hook: `useTicketsWorkspaceStore` → `useDataRendererStore`. File paths moved from `components/tickets/` to `components/data-renderer/`. Field-concept names (`GroupingField`, `OrderingField`, `DisplayProperty`, `ViewMode`) and prop field names (`tickets`, `onTicketClick`, etc.) stay unchanged.
- e03b790: Add workbench collections primitives

## 0.7.1

_2026-05-17_

### Patch Changes

- b8c09bd: bump mermaid from 11.14.0 to 11.15.0

## 0.7.0

_2026-05-16_

### Minor Changes

- 2fa3aa2: Add native extension theme and file icon theme contribution support.

### Patch Changes

- 8366f27: Estimate diff card heights from rendered line counts and remove the redundant diff body mount/unmount.
- 1465bb8: Add reusable virtualized palette component
- cb8b2d1: Virtualize chat panel message rendering.
- ebc2c7f: Use a shared performant splitter with collapsible dashboard panels.
- cb8b2d1: Show chat loading state before session messages hydrate.
- c256713: Replace project settings plugins with installed extension metadata.
- 2fa3aa2: Align file tree icon spacing with internal row icon sizing.
- 8366f27: Make ParamEditor rows more compact.
- 8366f27: Add split and unified layout options to the diff viewer menu.
- 8366f27: Improve diff viewer performance with virtualized file tree rows and tighter initial diff rendering.
- 48ba104: Improve dashboard route workbench performance
- 8d57ab1: Fix diff drawer header stacking and Storybook drawer width.
- 8366f27: Improve the diff viewer menu and expand/collapse behavior.
- 8366f27: Replace the repo picker file browser with an inline searchable list.
- 8d57ab1: Skip rendering oversized file diffs by default in the shared diff drawer.
- 8366f27: Use property params instead of a separate ParamEditor items API.
- 1cdb3c0: Show queued sessions with the queued status icon.
- 7fe76bc: Fix chat panel spacing, breadcrumb wrapping, and responsive ticket properties layout.
- 2f5fbad: Restore diff loading and keep interactive diff expansion while hiding only truly large diffs.
- e3693cb: Add the private pstdio-workbench package and workbench foundation APIs.
- 4e73f2e: Add hover actions with copy and timestamp metadata for assistant chat messages.
- 8366f27: Polish integration cards, breadcrumbs, and simple workspace tabs.
- 709dfc6: Make markdown and tool-rendered checklist items more compact.
- cb8b2d1: Make navigating between the project panels feel instant even with hundreds of sessions and many tickets.

  - `Sidebar` gains an opt-in `virtualize` prop that virtualizes the inner `TreeList` rows via `@tanstack/react-virtual`; the sessions sidebar opts in to keep render cost flat as session count grows.
  - The sessions panel defers mounting the heavy `SessionChatView` subtree one frame after the panel chrome paints.
  - The tickets panel renders its chrome immediately (no more blocking "Loading…" gate) and defers the heavy board view one frame so back-navigation from sessions/workspace feels instant.
  - The project workbench narrows `useRouterState` to a `location` selector so it does not re-render on unrelated router state changes.

- b04d6cf: Hide user message copy actions until the message is hovered or focused.

## 0.6.0

_2026-05-10_

### Minor Changes

- 8adca2c: Add activity components and align semantic UI theme tokens.

### Patch Changes

- 990b414: Cancel rich text link edits when selection leaves the link.
- eb2f9f4: Fix markdown editor escaping underscores during save/reload, which broke links over multiple round-trips.
- 990b414: Connect the link editor plugin in the markdown editor and add a link button to the floating edit bubble for inserting and removing inline links.
- 990b414: Fix rich text link editor positioning and URL validation.

## 0.5.2

_2026-05-07_

### Patch Changes

- f394c6a: Tune list, menu, input, and scrollbar chrome
- 5c5d634: Promote `KnownAgent`, `findAgent`, `KNOWN_AGENTS`, `KNOWN_AGENT_IDS`, and `isKnownAgentId` from `pstdio-agents` into `pstdio-api-contracts` so UI and storage layers no longer depend on the runtime LLM package.

## 0.5.1

_2026-04-29_

### Patch Changes

- 41f858d: Bound multiline sticky user messages with scroll handoff
- 92ce38e: Handle OpenCode question/todowrite UI support and make plugin command execution honor local PATH.
- f8edf81: Fix OpenCode question replies getting stuck and stale question prompts remaining visible.
- 92ce38e: Reduce xs button icon sizing in the shared Chakra recipe.
- 084969c: Fix ticket workspace grouping menus, filtered columns, list drag-and-drop, and list indentation.

## 0.5.0

_2026-04-24_

### Minor Changes

- f86d12b: Add Mermaid block preview and inline editing support in rich text markdown editors.
- 73e707e: Improve markdown editor code block authoring with inline editing, block insertion, and copy actions.
- 7676e4b: Allow dashboard users to stop active sessions from the chat composer.
- 000bdcb: Replace labels with tags system and add inline tag editing via badge dropdowns

### Patch Changes

- d9c5cd4: Add a sidebar action to create empty workspaces without starting a session and preserve workspace-only hook coverage
- ed09ec7: Add right-click resource context menus for ticket cards, workspace items, and session items using shared header action composition so default and plugin actions stay consistent with dialog, pending, and disabled behavior.
- 582bcae: Tune rich text spacing across the editor and blog
- 808e50b: Fix Claude Code tool timeline rendering so existing tool renderers resolve reliably and Edit and TodoWrite render with structured output.
- 948be5a: Fix ticket workspace grouping columns and trim default display fields.
- d0abed3: Fix markdown editors so nested list items render correctly from markdown and can be indented with Tab.
- 54f69cb: Add a centralized dashboard shortcut registry with project-level handlers, shortcut help, and shared menu shortcut labels
- 95e20be: Fix markdown bubble menu visibility so it only appears for non-collapsed text range selections.

## 0.4.0

_2026-04-17_

### Minor Changes

- 5dc9d76: Add checklist (todo item) support to MarkdownEditor
- b01f555: Rename SidebarNext to Sidebar, remove PanelMenu, and refresh @pstdio/ui accent tokens

### Patch Changes

- b01f555: Set selected text in dark mode to use `fg.inverted` for better contrast on accent highlights.
- b01f555: Refresh the orange theme palette for clearer warning states.
- b01f555: Use consistent sidebar header padding on both axes.
- b01f555: Restore semantic sidebar icon colors for session status rows.
- 013310f: Fix OpenCode session timeout and restart recovery: separate provider-managed lifecycle from activity-managed lifecycle and add disconnected session status
- b01f555: Extract reusable bubble and attached panel shells into @pstdio/ui and keep the attached panel mounted across layout-story navigation.
- e242254: Improve shared searchable menus for parent-child list switching and clearer browser headers.
- 62d3854: Highlight both the workspace and its active session in the ticket sidebar
- f21a710: Improve workspace diff loading, file navigation, and sidebar planning navigation cues
- b01f555: Add 1px spacing between sidebar tree items.
- c9a2e69: Fix bare URLs rendering as clickable links in rich messages.
- b01f555: Fix sidebar layout sizing and align panel header heights.
- 3a77d88: Render the project settings skill viewer with a file tree (icons + folders) and move the skill title and description above the editor so they align with its width. On startup, also auto-sync existing project skills that still hold a single SKILL.md file with the latest bundled multi-file skill (when the SKILL.md content is unchanged), and reinstall them to repos.
- b01f555: Reduce the sticky user message collapsed max height in chat sessions so pinned prompts consume less vertical space.
- b01f555: Make attached session panels resizable in the dashboard and shared UI shell.
- 2eaa0b3: Replace ticket workspace/session indicators with a unified workspace badge, including attempt-status tooltip support and sidebar/board integration.
- b01f555: Add a reusable sidebar project menu and update the layout story to match the app shell.
- 3dd7a83: Fix local workspace docker runs and improve long error toasts.
- b01f555: Refine UI surface and border tokens for the updated neutral palette.
- b01f555: Adjust dark active background color to better match the shared theme.
- b01f555: Move the version entry from the shared sidebar project menu into the dashboard Help menu.

## 0.3.1

_2026-04-06_

### Patch Changes

- 1d384f8: Replace the background permutation story with a surface composition story for buttons, menus, and modals.
- 1d384f8: Align TypeScript dependency ranges to ^5.9.3 across workspace packages.

## 0.3.0

_2026-04-03_

### Minor Changes

- 8b565f0: Release the updated @pstdio/ui dependency contract.

## 0.2.5

_2026-03-27_

### Patch Changes

- 47b5f7a: Keep ticket cards within kanban column bounds by wrapping long unbroken title strings and add Storybook coverage for URL-like tokens.
- 8eaf4ac: Add a shared searchable menu for hooks and repo branch selection.
- 8eaf4ac: Add a token usage story for the chat message parts renderer.

## 0.2.4

_2026-03-24_

### Patch Changes

- 8b04ba9: Show a workspace diff hub above session chat inputs for workspace-backed sessions.
- abadf39: Replace read-only Monaco diff surfaces with git-diff-view and add adapter coverage tests.
- 8b04ba9: Replace the session chat empty state with a reusable chat skeleton and unavailable-session fallback.

## 0.2.3

_2026-03-22_

### Patch Changes

- e6a54d3: Improve collapsed sticky user message: shorter height, no scroll, overlay show-more button, stays floating when expanded
- 05705ba: Use ScrollArea for rich-text content editable scrolling.

## 0.2.2

_2026-03-20_

### Patch Changes

- 7289bdd: Improve chat message spacing and add scroll-area handling for rich messages and chat input.
- c88802f: Add a configurable TicketsWorkspace with persisted display settings, filtering controls, and ticket grouping utilities.

## 0.2.1

_2026-03-17_

### Patch Changes

- 79285d3: Add startup script save/pull workflows and settings editor
- cad7cc9: Persist unsent chat drafts per session and cap composer height in the sessions chat panel.
- de3bae4: Keep the new-session chat editor stable while typing and add a sessions e2e regression test that verifies focus is retained across consecutive keystrokes.

## 0.2.0

_2026-03-15_

### Minor Changes

- a3cfc65: Add router-agnostic SidebarNext and SidebarTree components with persisted zustand state and story-driven behavior coverage.

## 0.1.1

_2026-03-13_

### Patch Changes

- 08be990: Add optimistic follow-up messaging and keep chat input focused after send.

## 0.1.0

_2026-03-11_

### Minor Changes

- 5134866: Initial release
