# Component Map

Use this map to choose the first component to inspect in the live Canvas catalog.

## Inputs

- Chakra recipe-backed `Button`, `Input`, `Textarea`, `Menu`, `Popover`, `Field`, and `InputGroup` are valid public
  building blocks when their styling comes from `psTheme`.
- `Checkbox`, `Radio`, `Switch`, and `Slider` cover package-owned controls with local behavior or styling beyond Chakra defaults.
- `ParamEditor` and `TagEditor` cover structured editing flows.
- Use icon buttons for compact tool actions and provide accessible labels.

## Navigation and lists

- `Breadcrumb` handles hierarchical page context.
- `Tabs` handles dense in-surface navigation; tab triggers should stay at `xs` density.
- `SearchableMenu` handles filtered action and selection menus.
- `ColumnFileBrowser`, `Sidenav`, `TreeList`, and `ListRow` cover navigable resource structures.
- Use `TreeList` for hierarchical sections and `ListRow` for individual row composition.

## Pannable workspaces

- Use `Canvas` from `@pstdio/ui/canvas` for the dotted background, fixed timeline-style zoom controls, pointer pan, wheel/pinch zoom, and keyboard navigation of a timeline or live-design workspace.
- Canvas callers own their content, camera, and saved layout. Pass the current `zoom`, and update it from `onZoom`. Configure positive `minZoom` and `maxZoom` bounds (defaults 0.25 and 1); every zoom input uses them. Pass the same limits to `zoomCanvas` when applying anchored zoom to a camera. The percentage button resets to 100%, clamped to those bounds.
- `onPan` receives content movement in screen pixels; native-scroll callers negate it. The forwarded ref points to the scroll viewport. Floating controls and the dot pattern stay fixed while content scrolls.
- Mark interactive content or separate drag targets with `data-canvas-control`. This preserves native input while Space-drag and middle-drag still pan over those regions. Keep portals in their native roots.
- Start from `Design system/Components/Layout/Canvas` canvas for both native scrolling with sticky headers and transformed live previews. Ordinary lists and documents still use `ScrollArea`.

For isolated native documents outside the React tree, `@pstdio/ui/scrollbars` exports `nativeScrollbarCss`, `nativeScrollbarThemeTokens` and `nativeScrollbarDefaults`. Capture the listed `--chakra-<token>` values from the owning surface and apply them under the corresponding CSS variable names inside the document, then inline the stylesheet. This keeps native document and nested scrollbars aligned with the ScrollArea theme without wrapping the author's content.
- Use `DependencyTimeline` from `@pstdio/ui/dependency-timeline` for dependency cards arranged in milestone sections and collapsible tracks. It uses `Canvas` and owns card measurement, dependency arrows, sticky headers, and windowed rendering. Supply `TimelineSection`, `TimelineTrack`, and `TimelineItem` data with your own card content, headers, editors, and action callbacks. Keep domain data and saved presentation in the caller. See `Design system/Components/Layout/Dependency timeline`.

- Use `KeyframeTimeline` from `@pstdio/ui/keyframe-timeline` for animation/video property tracks, keyframe editing, frame snapping, time rulers and playhead scrubbing. Callers own data, playback and persistence. Omit `onTracksChange` for review-only tracks; use `markers` for named moments. See `Design system/Components/Media/Keyframe timeline`.

## Data display

- `DataTable` handles tabular data.
- `DashboardRenderer` from `@pstdio/ui/dashboard-renderer` composes caller-owned metric, chart, and table sources in an editable responsive grid. Pass a controlled definition and `onChange` for Apply/Cancel editing, or omit the handler for read-only use. See **Design system/Components/Data display/Dashboard**.
- `KanbanRenderer` handles switchable board/list data views with filtering, grouping, and ordering.
- `Avatar`, `KanbanRendererCard`, `KanbanRendererList`, `ResourceBadge`, `WorkspaceBadge`, `InfoCard`, and `Activity` cover common data surfaces.
- Use `Design system/Foundations/Component gallery / Composites` for advanced examples before composing `KanbanRenderer`, `ParamEditor`, or `Activity` from scratch.

## Feedback and overlays

- `AlertMessage` provides dismissible errors. Set `dismissible={false}` for errors recorded as conversation content and give them the full message width. Use `ActionErrorSlot` within the affected control or view to keep the layout stable. Use `EmptyState` and `SessionIndicator` to communicate application state.
- `DeleteConfirmationModal`, `Palette`, and `RepoPickerDialog` cover overlay interactions.
- `PopoverHeader` gives titled popovers a shared icon, title, and optional actions. Pass `Popover.Title` as its title inside a Chakra popover. Keep dismissal on Escape and outside clicks; do not add a close icon.

## Text and agent UI

- `MarkdownEditor`, `PromptEditor`, `RichMessage`, and collaborative editor canvas examples cover rich-text surfaces.
- `ChatPanel`, `ChatInput`, `ChatMessage`, `ChatPrimitives`, `AttachmentList`, and `ToolInvocationTimeline` cover agent conversation UI.

## Charts

Import `Chart`, `GanttChart`, `chartColor`, and `chartPalette` from `@pstdio/ui/charts`. Use TanStack Charts for chart definitions and the shared components for theme, sizing, and tooltip integration. See [chart authoring](../../components/charts/README.md). Keep application data, forecasts, and filters outside the shared chart components.

For custom large flat lists, `VirtualList` owns measured viewport windowing and
retains focused rows. Supply stable `itemKey` values, a `ScrollArea` viewport ref
and an estimated row height. Prefer `TreeList` when navigation/selection keyboard
semantics are required. `VirtualRow` shares positioning with specialized virtual
lists; its geometry is layout rather than a new visual recipe.
