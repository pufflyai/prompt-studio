# @pstdio/ui

Shared React UI package for Prompt Studio apps. This package owns:

- reusable components
- design tokens, theme preferences, and the Workbench theme contract
- Canvas examples used as UI test cases

## Work with the live catalog

Browse Design System in the Canvas extension. Use Theme on a frame, and open the Frame editor's Props JSON on frames that declare `controls` to inspect their states and public API.

```sh
bun run --cwd packages/ui build
bun run --cwd extensions/canvas test
```

Keep `bun run canvas` running in its own terminal while you work; UI Canvas shows what it builds.

See [Canvas coverage](../../documentation/guides/development/0003-canvas-coverage.md) for authoring and isolated browser checks.

## Standalone Workbench

From the repository root, install the locked dependencies with the repository's Bun version, then start the preview.

```sh
bun install --frozen-lockfile
bun run --cwd packages/ui preview:workbench
```

Open [the Workbench preview](http://127.0.0.1:4174/) or [the dark theme](http://127.0.0.1:4174/?theme=dark).
The command builds the UI packages and opens the same sample workspace as **Workbench → Default workspace** in
Canvas. Notes, sessions, and output are local to the page. The preview needs no dashboard, API, sign-in, or project
database.

For a separate React app, import `Workbench`, its panels and hooks, and the theme helpers from
`@pstdio/ui/workbench`. Load the SDK and Workbench styles once in the app entry, then apply the theme to the element
that contains the Workbench and its overlays. The Workbench fills its parent, so give the parent a height.

```tsx
import "@ui-sdk/core/web.css";
import "@pstdio/ui/workbench.css";
import { applyTheme, resolveThemeFromTokens, Workbench } from "@pstdio/ui/workbench";

applyTheme(document.documentElement, resolveThemeFromTokens("light"));
```

## UI SDK migration

The Workbench and the shared search and resource menus use the SDK. Build consumers against the
candidate UI package before updating an extension's published dependency pin.

| Entry or component | Upgrade path |
| --- | --- |
| `@pstdio/ui/workbench` | Import the Workbench, panels, and layout hooks together so they share a React context. Load `@pstdio/ui/workbench.css` beside the SDK stylesheet. |
| `ChakraProvider` and `psTheme` | Import `ThemePreferenceProvider` and `@pstdio/ui/style.css` for a themed React view. The standalone Workbench also accepts the documented `applyTheme` setup. `@pstdio/ui/theme` exports theme conversion helpers. |
| `ScopedDialog`, `ScopedMenu`, `ScopedPopover`, and `useScopedMenu` | Use native UI SDK dialog, menu, and popover controls. Resolve the overlay destination with `useUiPortalContainer` when the host supplies `UiScopeRoot`. Use `ScopedDialogContent` for nested modal scope and `useScopedPopover` for retained views. |
| `Header` and `ListRow` | Pass native attributes and `style` for custom layout. The existing compact variants and commonly used layout aliases still work. Use CSS color values or theme variables for custom colors. |
| `TreeList` | Supply one CSS length or an existing named spacing value for `sectionGap` and `nodeGap`. Use a CSS variable whose value changes in media queries for responsive spacing. |
| `ResourceContextMenu` and `ResourceActionMenu` | Supply the existing action definitions. `onSelect` runs during selection and `onClick` waits for closing focus restoration unless the action keeps the menu open. |
| `ScopedTooltip` | Use `Tooltip` from `@pstdio/ui` with `content` and a trigger that forwards its ref. The shared tooltip applies the active view and dialog scope. |
| `SearchableMenu` | Pass a trigger element that forwards its ref and button props. Use CSS lengths for widths and native content for `emptyState`. `positioning` controls placement and gap. |
| `AlertMessage` | Pass native attributes and `style` for layout, such as `style={{ maxHeight: "10rem" }}`. Use `status` for the theme color and set a size or variant explicitly on recovery buttons. |
| `ResourceBadge` | Pass native attributes and `style` for layout. Use `onSelect` for an activatable badge and `onRemove` for its separate removal action. |
| `Checkbox`, `Switch` and `Radio` | Pass accessible labels, event handlers and refs directly to the control button. Use `style` or `className` for layout. The change callbacks still receive an object with `checked` or `value`. |
| `SelectionMenu` | Single required choices use radio items. A choice that can be cleared by selecting it again uses a checkbox item. |
| `NumberInputRoot` and `NumberInputField` | Use native styles for width. `onValueChange` reports the draft text as `value` and its numeric interpretation as `valueAsNumber`. |
| `Slider` | Pass CSS layout through `style` or `className`, and provide one accessible name per thumb. `onValueChangeEnd` fires when a changed value is committed. |
| `ParamEditorControlList`, `ParamEditorInlineGroup` and `Chip` | Use native element attributes, `style` and `className` for layout and appearance. |
| `EmptyState`, `LoadingState` and `DropIndicator` | Use native attributes and `style` for custom positioning and spacing. |
| `LogoLoader` | Use SVG `width` and `height` attributes to set the size. Set the fill through the element's text color. |
| `Activity` and `ResourceActivityFeed` | Use native element attributes, `style` and `className` for layout. Timeline and event props go to the list and list-item elements. |
| `ResizableSplitLayout` | Use `style` or `className` for custom spacing and presentation. The split side, size constraints, collapse behavior and named layout breakpoints use the existing props. |
| `ScrollArea` | Pass layout through `style` or `className`, including on `viewportProps` and `contentProps`. Read the scroller through `viewportRef` and set `type="always"` for persistent rails. |
| `ChatPrimitives` | Pass native element props to `Root` and `Viewport`, and SDK button props to `ScrollToBottom`. Use `style` or `className` for custom layout. |
| `ChatMessage` | `Root` and `Content` take native div attributes, including `ref`, `className` and `style`. Use `from`, `delivery`, `size` and `shape` for message variants. |
| `ResourceMenuItems` | Render these items inside an SDK `MenuContent`. `onSelect` still receives the action. |
| `PopoverHeader` | Use native element attributes, `className`, and `style`. Give the containing SDK popover its name with `PopoverTitle`. |
| `Breadcrumb` | Pass native navigation attributes and `style`. Use a CSS length or custom property for `separatorGap`. |
| `HorizontalMenuStack` and `DialogFormFooter` | Use native element attributes, `style` and `className` for layout. |
| `AttachedMenu` and `AttachedPanel` | Use native element attributes, `style` and `className`. `AttachedPanel` still accepts `width`, `minWidth` and `resizable`. |
| `BubbleButton` and `BubblePanel` | Give `BubbleButton` UI SDK button props. Both components accept native `containerProps`. Set offsets and dimensions with `containerProps.style`. |
| `@pstdio/ui/canvas` | Pass native viewport event and accessibility props. Set frame dimensions and styling with `style`; `h`, `minH`, `minW`, and `flex` remain available. Style focus with `.pstdio-canvas:focus-visible`. |
| `ProgressButton` | Use native button attributes and `style`. Use `progress.value = null` for indeterminate progress. |
| `TagSwatch` | Use native span attributes and `style` to change layout. Choose the color and glyph through `color` and `icon`. |
| `TagEditor` and `TagSettingsPanel` | Use the existing value and save callbacks. Per-option commands use checkbox menu items, and the default selector uses radio items. Press Alt plus Up or Down on a row's reorder control to change its position. |
| `SegmentedControl` | Options are radios and support arrow-key selection. Use `size`, `style` and `className` to customize the control. |
| `toaster` and `useToaster` | Prefer contextual feedback or the Workbench status bar. Existing clients can call the SDK toaster directly or use the deprecated `create` alias. The SDK toaster handles update, dismissal and Promise results. |

## Package Layout

- `src/components/*`: components and colocated examples (`*.canvas.tsx`)
- `src/theme/*`: theme, recipes, tokens, and theme helpers
- `src/index.ts`: public exports for `@pstdio/ui`
- `.canvas/*`: suite providers and test-only preview configuration

The root entry holds the light, widely reused components. A feature that pulls a
heavy dependency, such as the Lexical editor, Monaco, Mermaid, or the terminal,
gets its own entry: `./rich-text`, `./param-editor`, `./kanban-renderer`,
`./data-table`, `./charts`, `./dashboard-renderer`, `./chat-ui`, `./diff`, `./mermaid`, `./terminal`. Nothing reachable
from the root entry may import one of those, or every consumer's bundler emits the
heavy chunks even when the consumer never renders the feature.

Import `LazyMarkdownEditor` from `@pstdio/ui/lazy-markdown-editor` when a host registers
an editor before opening a document. This entry loads the editor when mounted; the
`./rich-text` entry also exports the eager editor and its supporting tools. Import
`ChatSkeleton` from `@pstdio/ui/chat-skeleton` to show a session loading state
without loading the conversation and editor implementation.

Code and diff editors follow the active theme preference, including live theme previews.
Themes can supply a `monacoTheme` palette. Otherwise, the editors use the built-in
light or dark palette for the preference's color mode.

## Chat Layout

`ChatPanel` fills its parent pane. The transcript and composer share a centered
column with a default maximum width of `46rem`. Set `--pstdio-conversation-width`
on the pane to override it. Narrow panes use their available width. Keep the
scroll area at the full pane width so its scrollbar stays at the pane edge.

The [chat width stories](src/components/chat-ui/components/chat-panel-width.canvas.tsx)
cover wide, narrow, and empty panes. Use these live previews as the design reference.

## Contributor Workflow

1. Implement or update the component in `src/components`.
2. Add or update Canvas examples next to the component to cover important user-visible states.
3. If the component is public, export it from `src/index.ts`, or from the entry that owns its heavy dependency.
4. If you add a new package entrypoint, update `package.json#exports`.
5. Run validations before opening a PR.

## Validation Checklist

From repo root:

```bash
bun run format
bun run lint
bun run build
bun run test
```

UI-specific check:

```bash
bun run --cwd packages/canvas-tests test
```

## Example guidelines

- Treat each example as a reproducible test case for a real UI state.
- Include states like default, loading, empty, error, long content, and disabled where relevant.
- Keep examples for exploration; put critical behavioral assertions in separate tests.
- Keep examples deterministic: avoid real network calls.


## Keyframe timeline

Import `KeyframeTimeline` and `KeyframeTrack` from `@pstdio/ui/keyframe-timeline`.
Pass numeric property tracks, a positive duration in seconds, `currentTime`, and
`onTimeChange`. Each key has a stable ID, time, numeric value and optional easing
(`linear`, `hold`, `ease-in`, `ease-out`, or `ease-in-out`). Group related tracks
with `group`. Frame snapping defaults to 60 fps and accepts a custom frame rate.

Supply `onTracksChange` to enable add, move, and delete.
Omit it for read-only review. A move onto an occupied frame preserves both keys.
The caller owns animation data, playback, persistence and undo. Optional controlled
`selection` and `onSelectionChange` connect an external inspector; otherwise the
component owns transient selection. Use `playing` and `onPlayingChange` to connect
transport controls to the caller’s clock. Pass `loop` and `onLoopChange` for the repeat
toggle in the transport toolbar.
Pinch or Ctrl-scroll over the time ruler to zoom around the pointer; ordinary horizontal
scrolling stays native. Timeline zoom is temporary and independent of the surrounding canvas.
Supply `onRestart` to restart a caller-owned
loop range; the default restart seeks to zero. Markers navigate named moments without
pretending to be editable property keys. Keys and markers use diamonds; transport uses
toolbar icon buttons. Keyframe actions use the app’s context menus. Right-click a track to add at that position;
right-click a key to delete it. Menus name their track and time. Shift+F10 opens these
menus from a focused track label or key; adding from a label uses the current playhead.
The active row is highlighted, and adding focuses the new key for immediate keyboard editing.
Selecting a key adds no detail row;
the caller owns value and interpolation editing. The timeline hugs its content and
scrolls inside a bounded parent.
Pass `loopRange` and `onLoopRangeChange` for draggable and keyboard-editable loop
boundaries. Handles snap to frames and preserve a positive range. Supply `settings`
for caller-owned playback options in the timeline settings menu. Panel sizing and
dismissal belong to the containing layout; the timeline has no header or close action.
After a panel resize, pass its available `maxHeight` so the timeline scrolls within
that height. Omit it for natural content height.
Group expansion is temporary. Groups use the app's shared rotating chevron and tree
reveal motion, including reduced motion. Collapsed tracks stay mounted and inert.

Arrow keys on the ruler seek by one frame; Shift seeks ten; Home/End seek the bounds.
Drag the playhead at any point along its height, or drag empty track space to scrub.
Selecting an authored key or marker preserves its exact time, including between-frame
positions, so its diamond aligns with the playhead. Dragging and keyboard timing edits
still snap to the frame grid.
Arrow keys on a focused key move it, and Delete removes it then focuses its track.
Pointer dragging uses the same snapping/collision rules. The timecode uses the
rounded nominal frame rate (non-drop-frame); timeline positions use seconds.
See **Components/Media/Keyframe Timeline** for Animation, ReadOnly, Empty, and Long.

## Charts

Use the themed TanStack components from `@pstdio/ui/charts`. See the [chart guide](src/components/charts/README.md) for sizing, palettes, tooltips, and Gantt dependencies.

## Dashboard renderer

Import `DashboardRenderer`, `DashboardDefinition`, and `DashboardDataSource` from
`@pstdio/ui/dashboard-renderer`. Load the shared UI stylesheet and apply the host theme.
Render in a parent with a bounded height. The renderer fills that parent and
keeps its toolbar above the scrolling widgets.

```tsx
const [value, setValue] = useState<DashboardDefinition>({
  mode: "vertical",
  widgets: [{ id: "orders", title: "Orders", kind: "metric", source: "sales",
    layout: { x: 0, y: 0, w: 4, h: 3 } }],
});
const sources: DashboardDataSource[] = [{
  id: "sales", name: "Sales", metric: { value: 1240, description: "+12% this week" },
  series: [{ label: "Monday", value: 120 }, { label: "Tuesday", value: 140 }],
  table: { data: [{ Day: "Monday", Orders: 120 }], columnTypes: { Orders: "number" } },
}];
return <DashboardRenderer title="Sales" value={value} sources={sources} onChange={setValue} />;
```

Sources provide metric values, labeled numeric series, and/or read-only table data.
Grouped bars stack points by `label` and `group`. Source IDs are application-owned
strings. Updating sources refreshes content without discarding layout edits. Pass
filters or refresh controls in `actions`; fetching and errors belong to the caller.

Use a `"scatter"` widget with `source.scatter` to plot numeric X/Y points. Each
point can have a label and a color group, such as an existing cluster assignment.
Set `xLabel` and `yLabel` on the scatter source to name the axes. A `"ring"`
widget sums positive series values by label and shows each label's share.
Use the same set of cluster names in the scatter groups and ring series to
match their colors.

Widget settings let readers edit the title and description, choose an accent
for a line, bar, or sparkline, and pick a color for each series, cluster, or
ring slice. Choosing **Default** restores the chart's palette. Widgets without
a graph show text settings.

For charts with their own marks, legends, or interactions, set the widget's kind
to `"custom"` and pass its component as `content` on the matching source. Only
the source ID is saved in the dashboard definition. A blank widget title lets
the content supply its heading and uses the source name for the card's
accessible label. To put a custom chart's heading and description in the widget
editor, set them on the widget definition. Set `customWidgetDefaults` on a
source to prefill those fields when adding a custom widget. The card scrolls
when the component is taller than the widget.
Place SDK overlays in the widget’s `useUiPortalContainer()` destination. Use
`useScopedPopover` to dismiss a popover when its owning widget is hidden.
To make a custom chart's colors editable, pass a `content` callback and a
`colorSettings` label with optional series keys. The callback receives the
resolved CSS colors plus the edited title and description.

Pass `renderToolbar={(controls) => <PageToolbar>{controls}</PageToolbar>}` to put
the same Edit, Apply, and Cancel controls in an existing page toolbar. The callback
replaces the renderer's default header.

Omit `onChange` for read-only use. With it, Edit dashboard opens a draft; Apply emits
the complete definition and Cancel emits nothing. The caller owns the saved value,
persistence, permissions, and undo. An async `onChange` can reject to retain the
draft and display its error with Retry. A successful save stays visible while the
caller publishes a previous definition or an earlier pending save. Once the caller
publishes the applied definition or a distinct correction, `value` is authoritative
again. Callers discard older async results before publishing them as `value`.

Use stable unique widget IDs. Titles may be empty. Layout coordinates use a
12-column grid with widths from 3 to 12 and heights of at least 3 rows. Narrow
presentation preserves those saved widths.
Modes are `vertical` (Compact up), `horizontal` (Compact left), and `free`.

See **Design system/Components/Data display/Dashboard**, frame **Editable dashboard**. It replaces
the PS-1177 proposal frame and retains its `Dashboard` export and frame ID.
