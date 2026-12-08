# @pstdio/ui-core

Shared components, theme conversion, and document styles for Prompt Studio UI. The package is available in this workspace ahead of the coordinated UI SDK cutover.

| Import | Use |
| --- | --- |
| `@pstdio/ui-core` | Import shared React components and resolve a complete theme. |
| `@pstdio/ui-core/components` | Import UI SDK controls and UI Core recipes. |
| `@pstdio/ui-core/theme` | Validate and convert VS Code themes, read semantic and concrete engine colors, or project SDK variables. Works in a non-browser process. |
| `@pstdio/ui-core/runtime` | Apply an already resolved appearance to a document root or preview surface. |
| `@pstdio/ui-core/collection-action-bar` | Share a search field, filter and display menus, and view actions across collection views. |
| `@pstdio/ui-core/data-table` | Render collections with sortable, reorderable columns, grouped rows, and selection actions. |
| `@pstdio/ui-core/workbench` | Compose a Workbench from framed panels, fixed or resizable docks, an activity rail and a floating Side panel. |
| `@pstdio/ui-core/kanban-renderer` | Render a collection as a draggable board or list. |
| `@pstdio/ui-core/dashboard-renderer` | Compose a responsive dashboard with customizable widgets and direct reorder and resize controls. |
| `@pstdio/ui-core/timeline` | Compose a frame-based media timeline or display activity and milestones. |
| `@pstdio/ui-core/calendar` | Compose a UI SDK calendar or edit an event schedule by week or month. |
| `@pstdio/ui-core/canvas` | Compose a pan-and-zoom surface or edit drawing layers and their properties. |
| `@pstdio/ui-core/workflow` | Wire a workflow graph with pointer or keyboard and run its reachable steps. |
| `@pstdio/ui-core/visualizations` | Use themed TanStack charts and dependency Gantt charts. |
| `@pstdio/ui-core/mermaid` | Render an isolated, themed Mermaid diagram. |
| `@pstdio/ui-core/rich-text` | Edit a Markdown document with Lexical and format a selection in the action bubble. |
| `@pstdio/ui-core/code-editor` | Edit source with Monaco and configure workers for the document. |
| `@pstdio/ui-core/collaborative-markdown` | Edit a shared Yjs Markdown document, track participant selections, navigate headings, and preview the result. |
| `@pstdio/ui-core/parameter-form` | Render schema-driven fields, including file input and paged async options. |
| `@pstdio/ui-core/terminal` and `/terminal.css` | Bind xterm to a caller-provided session and apply concrete colors. |
| `@pstdio/ui-core/rich-text-view` | Render Markdown with headings, code, lists, and GFM tables. |
| `@pstdio/ui-core/icons` | Use themeable UI glyphs and resolve file names against an icon theme. |
| `@pstdio/ui-core/styles.css` | Load the foundation, fonts, and all recipe styles in the owning document. |
| `@pstdio/ui-core/base.css` | Load tokens, typography rules, and themed SDK controls for a foundation-only surface. |
| `@pstdio/ui-core/fonts.css` | Add Inter and Onest to a foundation-only surface. Font files load from the stylesheet’s adjacent `fonts/` directory. |

```ts
import "@ui-sdk/core/web.css";
import "@pstdio/ui-core/styles.css";
import { applyTheme } from "@pstdio/ui-core/runtime";
import { parseVsCodeColorTheme, resolveTheme } from "@pstdio/ui-core/theme";

const resolved = resolveTheme(parseVsCodeColorTheme(themeAsset), "dark");
applyTheme(document.documentElement, resolved);
```

Use `/theme` and `/runtime` in consumers that only need theming. The root entry includes the React component exports. React components require React 19.2 or newer.

The host resolves its selected theme and loads both stylesheets before mounting a view. Call `applyTheme` on the same target with a new resolved appearance when the selection changes. Every appearance contains the full set of projected colors, so each application replaces the preceding values. Pass a preview container to scope the appearance to its descendants. Mount preview overlays inside that container.

`resolved.variables` contains the CSS projection. `resolved.tokens` retains concrete semantic and imported engine colors. Use `createMonacoTheme` to convert Monaco syntax rules and colors, or read the `colors.vscode.terminal.*` tokens for terminal colors. The JavaScript entry points have no import-time DOM effects. The host loads the stylesheets, selects the theme, and distributes its tokens. UI Core's stylesheet includes Onest for headings and controls and Inter for body text.

UI Core reads optional `pstdio.uiCore` settings from the theme asset. Set `fontFamily` and `monoFontFamily` to ordered arrays of family names and generic fallbacks. Use `fontSize` for body text and `titleSize`, `headingSize`, `subtitleSize`, `labelSize`, and `captionSize` to adjust the type scale. Set `spacing`, `radius`, `buttonRadius`, `tabRadius`, `borderWidth`, `focusWidth`, `controlPadding`, or `panelPadding` in CSS pixels. Set `buttonBorderStyle` to `solid` or `outset`, and `inputBorderStyle` to `solid` or `inset`. The host's resolved `uiCore.*` tokens carry these settings. The optional third argument to `resolveThemeFromTokens` supplies fallback settings.

Theme assets can combine these optional UI Core styles. Omitted settings use the default style.

| `pstdio.uiCore` setting | Opt-in appearance | Optional `pstdio.colors` roles |
| --- | --- | --- |
| `alertStyle: "framed"` | Raised alerts and a colored title bar for alert dialogs | `bg.alert`, `fg.alert`, `bg.alert.title`, `fg.alert.title` |
| `scrollbarStyle: "beveled"` | Native scrollbars with square tracks and raised thumbs. Set `scrollbarSize` to adjust their width in CSS pixels. Chromium and WebKit can also render arrow buttons. | `bg.scrollbar.track`, `bg.scrollbar.thumb` |
| `tabStyle: "beveled"` | Raised tabs with the selected tab joined to its panel | `bg.tab`, `bg.tab.hover`, `bg.tab.selected`, `fg.tab`, `fg.tab.selected`, `border.tab.light`, `border.tab.dark` |
| `inputBorderStyle: "inset"` | Recessed fields with raised stepper buttons | `bg.input`, `fg.input`, `bg.input.disabled`, `border.input.light`, `border.input.dark` |

Use `border.bevel.light` and `border.bevel.dark` for the shared raised edges on alerts, scrollbars, and field buttons.

Kanban cards require `id`, `title`, and `stage`. Stage definitions require `id` and `label`. Priority, owner, and stage icons are optional.

Use `CollectionActionBar` with a controlled `search` value and change handler. Supply menu items or a picker panel for `filter` and `display`, and pass view-specific buttons through `actions`. `FilterButton` also works on its own. Use `FilterButtonGroup` for an active rule with an edit menu and a clear button. Each view owns its filters, columns, and result data. The collection action bar entry uses React, UI SDK React, Emotion, and Lucide React. The root and `/components` also export the table and require TanStack React Table.

Use `TableDisplayPanel` for a table's Display popover. Pass the display settings and `DisplayColumns` to show the two sections side by side when space permits.

Add `data-joined` to a `ToolbarGroup` for adjacent actions with square joins and outer corners that follow `buttonRadius`. Use `NestedTreeNavigation` for a tree that opens one level at a time. Give branch items `children` and use `value` and `onSelect` for the selected leaf. Use unique values for leaf items.

Load the package's stylesheet once for recipe styles. The Lexical editor accepts controlled Markdown, supports editable checklists and syntax-highlighted code, and displays Markdown tables while you edit the text around them. The editor uses its normal border while focused. Set `focusOutline` to show the theme’s focus ring. Select text to open the formatting bubble. Choose the link action to enter or edit a URL, then press Enter to apply or Escape to cancel. With text selected, Alt+F10 focuses its actions. Supply `RichTextBehavior` entries to contribute bubble actions, React plugins, or command registrations with cleanup. Behaviors can also supply nodes and Markdown transformers when the editor mounts. Import the render-only entry for transcripts and other read-only content. The chart entry uses `@tanstack/charts`, and the Mermaid entry loads its renderer when a diagram mounts.

Pass optional behaviors to `RichTextEditor` from `@pstdio/ui-core/rich-text`:

- `slashCommandBehavior` offers **Code block** and **Divider** when a paragraph starts with `/`. Press Enter to keep typing inside the code block or in a new paragraph after the divider. Use `createSlashCommandBehavior({ divider: false })` for a code-only menu.
- `createResourceReferenceBehavior(search)` opens the resource picker at `@`. Supply a search function that accepts a query and an abort signal and returns matching `{ label, href }` entries, synchronously or asynchronously. The chosen resource becomes a Markdown link. Use Arrow Up, Arrow Down and Enter to choose, or Escape to dismiss.
- A behavior's `selectionAction` takes a label, an optional icon and an `onSelect(text)` callback. The **Ask agent** example passes the selected excerpt to a preview-local composer. A host can use the callback to open its own agent session.

Use `ScheduleCalendar` to show events in a timed week or a month grid. Pass `onEventsChange` to enable editing. Click an event or press F2 to edit inside its card. Click an empty week slot to add a draft card there. Drag a timed card to move it, or drag its top or bottom edge to adjust its start or end in 15-minute steps. Alt and the arrow keys move the focused card. The Up and Down keys resize a focused edge. Event times use local `HH:mm` values on the event's date. Omit the start time for all-day events. Enable `workWeek` for a Monday–Friday schedule that expands to include weekend bookings or a selected weekend date. The clock switches between 12h and 24h in both views. Set an event’s `category` to `meeting`, `focus`, or `away`. Weekly booked hours count overlapping time once and exclude all-day and away events.

The drawing and workflow recipes fit their content on open and expose pan and zoom controls. In the drawing editor, select a shape and drag a corner handle to resize it. You can also focus a handle and press an arrow key. Double-click a text shape or press F2 to edit it in place. Supply `onNodesChange` to enable workflow node movement. Drag the node or focus it and use Alt with an arrow key. Connection ports use their own pointer and keyboard controls.

Set `pstdio.uiCore.iconSize` and `iconStrokeWidth` for interface icon geometry. Use `IconThemeProvider` to substitute named glyphs, map file names or extensions, or accept a normalized file icon contribution from the host. Register the contribution's fonts in the owning document.

## UI Canvas

Open **Workbench → Default workspace** for project Home. **Notes** opens a standalone editor with resource navigation. Use **Open as Main tab** from a resource's context menu to work with multiple open documents. **Workspaces** opens the Files and Diff views. **Settings** opens the workspace layout preferences. Open **Sessions** for a sample review conversation, or use the chat bubble for a new session. The project header controls navigation, Side, Bottom, and fullscreen. Pin a preview from its tab menu to keep it while browsing the document tray. Drag the last Side or Bottom tab to the opposite edge to move its panel, or drag the whole Bottom panel into a closed Side to exchange their tabs. The review conversation keeps its draft while moving between panels, and its composer accepts sample attachments. Use **Reopen closed tab** or Alt+Shift+R to restore a closed tab.

Open **Core Components → Component gallery**. The **Collection action bar** frame shows the same component used in **Kanban renderer** and **Data table**. The gallery and the **UI Core** foundation frames follow Prompt Studio’s active theme through Canvas. The gallery frames live in the workspace. Its shared preset resolver is built at `/examples/gallery-theme` for the design preview.

Under **Foundation (UI Core) → Theme**, open **Colors** for palette swatches, **Typography** for type samples and font stacks, or **Spacing & radius** for the spacing scale, corners, and border values. **Recipes → Browser modal** shows resource browsing and the command palette using the same searchable dialog.

The **Tree navigation** frame shows grouped files, a pinned list that supports drag and keyboard reordering, a notebook where you can create and edit entries, and a nested settings tree. Nested settings slide between levels. Use Back or Escape to return. Notebook data lives in the preview session.

The **Editable views** frame pairs saved view tabs with a sample team table. Use **Add view** to create a tab. Right-click a tab or press Shift+F10 while it has focus to rename, duplicate, or delete that view. Drag a tab or press Alt+Left or Alt+Right to reorder it. Try saving or resetting their filters, column visibility, and sort order while editing the same rows across views. Changes live in the preview session.

The **Tag editor** frame uses the public `TagEditor`. Add or rename states inline, change their color and icon together, reorder, set commands, and choose a default. Save and Reset apply to the preview's working copy.

Open **Recipes** for dedicated canvases for visualizations, the Lexical rich-text editor, the Monaco code editor, themeable icons, timeline, calendar, drawing, workflow, dashboard, chat, the browser modal, and the resizable panel. Calendar has separate Week schedule and Month planning frames. Dashboard has an editable release dashboard and a read-only summary.

**Recipes → Settings menu → General** shows grouped preferences with right-aligned controls. Import `SettingsMenu` from `@pstdio/ui-core/components` and supply groups of controlled boolean, selection, and action fields. Switches and selections report changes immediately. Action rows display the current value and open a caller-provided picker. The example uses preview-local preferences and sample folders.

Open **Foundation (UI Core) → Retro palettes** to compare Windows 98 and 8-bit using the same UI Core component gallery. Windows 98 uses raised buttons and tabs and recessed inputs. 8-bit uses a monospace font, wider spacing, heavier borders, and a thicker focus indicator. The frames can also switch to Prompt Light, Prompt Dark, or Follow app.

## Migrating from `@pstdio/ui`

Migrate one consumer at a time and verify it through its normal application entry point. Check component props, styling, and behavior even when the import path suffix matches.

| Legacy entry point | UI Core migration |
| --- | --- |
| `@pstdio/ui/rich-text` | `@pstdio/ui-core/rich-text` exposes the controlled Markdown `RichTextEditor` and Lexical behaviors. The Workbench `MarkdownEditor` still uses the legacy entry point for collaboration, section navigation, resource link resolution, and source ranges. |
| `@pstdio/ui/data-table` | `@pstdio/ui-core/data-table` exposes the UI Core table and its column definitions. Translate provider-backed tables and custom cell renderers before migrating a consumer. |
| `@pstdio/ui/dashboard-renderer` | `@pstdio/ui-core/dashboard-renderer` accepts React content per widget and a controlled widget array. Adapt legacy source definitions and saved layouts before switching consumers. |
| `@pstdio/ui/kanban-renderer` | `@pstdio/ui-core/kanban-renderer` exposes the UI Core board and list. Adapt the consumer's collection state and drag handlers to the new props. |


### Workbench panels

Use `Panel` for a framed region. Supply `header` when the region needs chrome, or `navigation` for a navigation landmark. In `Workbench`, supply `main` and the docks the page provides. Pass a `mode` to set header visibility, closing, resizing, floating, and movement per region. The controlled `fullscreen` prop presents Main alone when the mode allows it. Each dock accepts its content, label, size limits, allowed positions, and visibility. Main stays available when its last tab closes or moves. For a tabbed auxiliary dock, pass its current `tabCount` to close it when the last tab leaves. Control position or visibility with the corresponding value and change callback when an application owns the layout.

Drag the grip or unused header space of an attached panel onto a dock target. The grip appears near the pointer or on keyboard focus. From the keyboard, focus **Move panel**, press Space, choose an edge with an arrow key or F for floating, and press Enter. Escape cancels. Use the corner grip or its arrow keys to resize a floating Side panel. The three-dot dividers show where panels resize. A whole-panel drag highlights a short bar at the destination edge.

Closing a floatable Side panel reveals its launcher bubble. Drag the bubble or the floating panel’s move grip to snap left, center, or right. Right-click the panel header or press Shift+F10 on its move grip to choose **Move freely**, **Snap to alignment**, or **Reattach Side panel**. Alt+Shift+arrow keys move the focused bubble or floating panel grip. Set `side.bubble` to false for layouts that supply their own launcher. Side retains its mounted content across these changes.

For movable document tabs, give each destination `Panel` a `tabRegion` and pass drag points from `ReorderableTabs` to `workbenchTabDestination`. It returns the destination and insertion position. Dropping at the left or right edge opens a closed Side dock. The top and bottom edges open a closed Bottom dock. Pass the destination to `Workbench.tabDrop` for the edge indicator and apply its `edge` when committing a drop. `useWorkbenchDockPositions()` supplies the current panel edges to controls and menus. Wrap the workspace in `WorkbenchViews` and pair each `WorkbenchLiveView` with a `WorkbenchViewOutlet` of the same ID to keep editor state when tabs move.

Open **Workbench** for Default workspace and five standalone examples in `examples/gallery/showcases`. Boombox plays locally synthesized tracks and manages a queue. Kiln animates a 3D scene from editable position keys. Pigeon handles a local mailbox and composer. Scribble edits notebook pages across two panes. Zipline’s Filter menu narrows both the issue collection and its release dashboard. Display switches between board and list and controls assignee and priority visibility. Each frame uses UI Core and keeps sample work in memory for the preview session.

**Recipes → Timeline** previews a 20-second sequence at 24 fps. Scrub the ruler, play or pause, return to the start, and toggle tracks by their labels. Drag clips or use the arrow keys to move them. Import `MediaTimeline` from `@pstdio/ui-core/timeline` and pass tracks and clips with frame-based start and end times. Supply `onClipsChange` to enable editing.


The Chat recipe uses a measured, virtualized transcript. Enable **Long conversation** in the frame editor to exercise a history of 240 build checks. Sending a prompt jumps to the latest turn. Scrolling back through history keeps the reading position when a reply arrives.

The dashboard recipe canvases exercise the public imports in **Recipes → Terminal**, **Collaborative Markdown**, **Parameter form**, **File changes**, **Paged collections**, **Code editor**, **Notification inbox**, and **Chat**. **Core Components → Component gallery** demonstrates the shared confirmation dialog.

Pass `page` to a paged Kanban list and `stagePages` when the provider pages each stage independently. Supply the total count and the next-page action. Pass a new cursor when an empty page still has a continuation. `DataTable` uses the same end-of-results behavior through `onLoadMore`. The caller owns paging, filtering, saved views, and mutations.

`DiffBrowser` accepts lightweight file summaries and a `loadDiff(file, signal)` callback. Give each changing summary a `revision` and provide its `kind` for binary or generated changes. The browser cancels obsolete loads when the active file changes.

Before mounting Monaco, import the worker URLs from `@pstdio/ui-core/monaco-workers/` with the host's asset loader and pass them to `configureMonacoWorkers`. Return a module Worker for the requested language label. The generic `editor.worker.js` handles labels without a language service. Use `ts.worker.js` for JavaScript and TypeScript, `json.worker.js` for JSON, `css.worker.js` for CSS variants, and `html.worker.js` for HTML variants.
