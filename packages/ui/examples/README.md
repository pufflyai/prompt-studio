# Examples

`examples/gallery` holds every UI Canvas example for `@pstdio/ui`. `examples/performance` holds the
published performance example extension and is unrelated to the gallery. Only `examples/performance` ships in
the npm package.

## Layout

| Path | Canvas title | Holds |
| --- | --- | --- |
| `gallery/gallery/*.canvas.tsx` | `Design system/Gallery/<Family>` | One canvas per component family: Foundations, Forms, Feedback, Overlays, Folder picker, Navigation, Data display, Tree list, Data table, Layout, Media. |
| `gallery/retro-themes.canvas.tsx` | `Design system/Gallery/Retro themes` | The core controls in the Windows 98 and 8-bit themes from Prompt Studio Dev, side by side. |
| `gallery/recipes/*.canvas.tsx` | `Design system/Recipes/<Workflow>` | Workflows composed from several components: chat composer, panel, messages, questions, collection view, kanban, parameter editor, settings, markdown editor, editors and diffs, dashboards. |
| `gallery/recipes/ui-canvas/*.canvas.tsx` | `Extensions/UI Canvas/...` | Fixtures that the Canvas extension and its browser checks open by id. Keep their paths, exports and sizes. |
| `gallery/showcases/*.canvas.tsx` | `Design system/Showcases/<Name>` | Whole pages composed from many components. |
| `gallery/<group>/<family>/*.tsx` | — | Example components and fixtures. They are not canvases. |
| `gallery/create-examples.tsx` | — | `createExamples(meta, states)`: one component with a "Choose example" menu for several states. |
| `gallery/gallery-frame.tsx`, `gallery/gallery-theme.ts` | — | The shared `Gallery` frame and the themes it can apply. |

Proposal studies stay with their ticket in `src/proposals/<ticket>/`.

## Frames and themes

Every frame renders inside `Gallery`, which applies the frame's canvas theme with the regular
`ThemePreferenceProvider`. A frame therefore shows any installed theme from its Theme menu: the Prompt themes,
contributed themes such as Windows 98 and 8-bit, and the imported VS Code palettes. When UI Canvas sends only a
theme id, `resolveGalleryTheme` supplies the tokens, building the retro themes with `createThemeTokens` from their
bundled JSON just as the extension does. Canvases that lay out their own frames, such as the UI Canvas fixtures and
proposals, add `withGalleryTheme` to their `decorators` instead.

Do not add a frame per built-in theme. Add a frame with `defaultTheme` only for a theme that the Theme menu does not
list, such as `vscode-flat-dark`, `charts-forest`, `windows-98` or `8-bit`.

## Adding an example

1. Find the family or workflow it belongs to in the table above. Add a new canvas only for a new family or workflow;
   do not add one per component.
2. Put the example in `gallery/<group>/<family>/<name>.tsx`. Use deterministic local fixtures, and import the
   package through `@/`.
3. Put each state in a `CanvasFrame` object and export one component for the subject:
   `export const ThingExamples = createExamples(meta, { Default, Empty, Loading })`. The first state shows first;
   the others are in its "Choose example" menu, labelled by their `name` or by their key in sentence case.
4. Add one frame for the subject to the family canvas. `Gallery` reads the frame's theme, so the frame only names
   its example:

   ```tsx
   export const Thing = {
     render: () => <Gallery title="Thing" example={ThingExamples} />,
   } satisfies CanvasFrame;
   ```

   A frame with an intrinsic height gets the title and padding. When the example is a page that fills the viewport,
   set `fullscreen: true` on the frame and `fullscreen` on `Gallery` instead of a title: the example then owns the
   whole frame. Set `name` only when the export name in sentence case is not the right label.
   An example that fills the viewport sizes itself with `var(--gallery-viewport, 100vh)`, not `100vh`: below the
   example menu, plain `100vh` would grow the frame each time it is measured.
5. Add another frame only for a state the example menu cannot reach: a theme the Theme menu lacks, a frame with
   `controls` or `motion`, a modal dialog that opens on mount and hides the menu, or a state that must stay isolated
   from its siblings, such as the folder picker drafts. `createExampleFrames(meta, states)` returns one component
   per state for those frames.
6. Run `bun x pstdio-canvas build` and `bun run typecheck` in `packages/ui`. Canvas browser checks open a state as
   `openCanvasPreview(page, "packages/ui/examples/gallery/<canvas>.canvas.tsx#<Frame>", "<Example label>")`.

Biome's file length limit does not apply to `examples/gallery`, but split a module when it holds unrelated
examples.

## Moved canvases

Each old canvas became one frame, and its old frames became examples in that frame's menu. Built-in theme frames
were retired; use the frame's Theme menu instead:

- `foundations/component-gallery#PromptLight`, `#PromptDark`, `#PromptContrastLight`, `#PromptContrastDark`
- `components/charts/visualizations#Light`, `#Dark` (now `gallery/foundations#Visualizations`); `#CustomPalette`
  is `gallery/foundations#VisualizationsCustomPalette`
- `components/chat-ui/components/chat-message-surfaces#Light`, `#Dark`, `#ContrastLight`, `#ContrastDark`

`components/overlays/menu-selection#PaleSelection` is `gallery/overlays#MenuSelectionPaleSelection`.

| Old canvas (`src/...`) | New frame (`examples/gallery/...`) |
| --- | --- |
| `components/activity/activity` | `gallery/data-display#Activity` |
| `components/canvas/canvas-gestures` | `gallery/layout#CanvasGestures` |
| `components/canvas/canvas` | `gallery/layout#Canvas` |
| `components/charts/charts` | `recipes/dashboards#Charts` |
| `components/charts/visualizations` | `gallery/foundations#Visualizations` |
| `components/chat-ui/components/ai-conversation` | `recipes/chat-messages#AiConversation` |
| `components/chat-ui/components/ai-message` | `recipes/chat-messages#AiMessage` |
| `components/chat-ui/components/ai-response` | `recipes/chat-messages#AiResponse` |
| `components/chat-ui/components/attachment-list` | `recipes/chat-composer#AttachmentList` |
| `components/chat-ui/components/chat-input-delayed-enable` | `recipes/chat-composer#DelayedEnable` |
| `components/chat-ui/components/chat-input-submission` | `recipes/chat-composer#FollowUpSubmission` |
| `components/chat-ui/components/chat-input` | `recipes/chat-composer#ChatInput` |
| `components/chat-ui/components/chat-message-actions` | `recipes/chat-messages#MessageActions` |
| `components/chat-ui/components/chat-message-surfaces` | `recipes/chat-messages#MessageSurfaces`, `#MessageSurfacesMonokai`, `#MessageSurfacesDracula`, `#MessageSurfacesSolarizedLight` |
| `components/chat-ui/components/chat-panel-activity` | `recipes/chat-panel#ActivityLayout` |
| `components/chat-ui/components/chat-panel-alerts` | `recipes/chat-panel#Alerts` |
| `components/chat-ui/components/chat-panel-async-questions` | `recipes/chat-questions#AsyncQuestions` |
| `components/chat-ui/components/chat-panel-composer-fallback` | `recipes/chat-composer#ComposerFallback` |
| `components/chat-ui/components/chat-panel-decision` | `recipes/chat-composer#ComposerDecision` |
| `components/chat-ui/components/chat-panel-images` | `recipes/chat-panel#Images` |
| `components/chat-ui/components/chat-panel-links` | `recipes/chat-panel#Links` |
| `components/chat-ui/components/chat-panel-long-activity` | `recipes/chat-panel#LongActivity` |
| `components/chat-ui/components/chat-panel-measurement` | `recipes/chat-panel#Measurement` |
| `components/chat-ui/components/chat-panel-question-identity` | `recipes/chat-questions#QuestionIdentity` |
| `components/chat-ui/components/chat-panel-question-stream` | `recipes/chat-questions#QuestionStream` |
| `components/chat-ui/components/chat-panel-queued-edit` | `recipes/chat-questions#QueuedFollowUpEdit` |
| `components/chat-ui/components/chat-panel-rendering` | `recipes/chat-panel#Rendering` |
| `components/chat-ui/components/chat-panel-resize` | `recipes/chat-panel#Resize` |
| `components/chat-ui/components/chat-panel-streaming-ready` | `recipes/chat-panel#StreamingReady` |
| `components/chat-ui/components/chat-panel-surfaces` | `recipes/chat-composer#ComposerSurfaces` |
| `components/chat-ui/components/chat-panel-web-links` | `recipes/chat-panel#WebLinks` |
| `components/chat-ui/components/chat-panel-width` | `recipes/chat-panel#Width` |
| `components/chat-ui/components/chat-panel-working-indicator` | `recipes/chat-panel#WorkingIndicator` |
| `components/chat-ui/components/chat-panel` | `recipes/chat-panel#Overview` |
| `components/chat-ui/components/chat-panel.performance` | `recipes/chat-panel#Performance` |
| `components/chat-ui/components/chat-question-navigation` | `recipes/chat-questions#QuestionNavigation` |
| `components/chat-ui/components/chat-question-regressions` | `recipes/chat-questions#QuestionInterruptions` |
| `components/chat-ui/components/collapsed-user-message` | `recipes/chat-messages#CollapsedUserMessage` |
| `components/chat-ui/components/conversation-browse` | `recipes/chat-panel#ConversationBrowse` |
| `components/chat-ui/components/conversation-library` | `showcases/screens#ConversationLibrary` |
| `components/chat-ui/components/harness-controls` | `recipes/chat-composer#HarnessControls` |
| `components/chat-ui/components/message-parts-renderer` | `recipes/chat-messages#MessageParts` |
| `components/chat-ui/components/model-swap-separator` | `recipes/chat-messages#ModelSwapSeparator` |
| `components/chat-ui/components/question-prompt-controls` | `recipes/chat-composer#QuestionForm` |
| `components/chat-ui/components/queued-conversation` | `recipes/chat-questions#QueuedConversation` |
| `components/chat-ui/components/queued-edit-recovery` | `recipes/chat-questions#QueuedEditRecovery` |
| `components/chat-ui/components/queued-submission` | `recipes/chat-questions#QueuedSubmission` |
| `components/chat-ui/components/timeline` | `recipes/chat-messages#Timeline` |
| `components/chat-ui/components/tool-invocation-timeline` | `recipes/chat-messages#ToolInvocationTimeline` |
| `components/chat-ui/components/workspace-hub` | `recipes/chat-panel#WorkspaceHub` |
| `components/collection-view/advanced-filter-menu` | `recipes/collection-view#AdvancedFilterMenu` |
| `components/collection-view/advanced-filter` | `recipes/collection-view#AdvancedFilter` |
| `components/collection-view/collection-filter` | `recipes/collection-view#CollectionFilter` |
| `components/collection-view/collection-view-bar` | `recipes/collection-view#CollectionViewBar` |
| `components/collection-view/collection-view-criteria` | `recipes/collection-view#FilterRow` |
| `components/collection-view/collection-view-tabs` | `recipes/collection-view#ViewTabs` |
| `components/collection-view/display-sort-control` | `recipes/collection-view#DisplaySortControl` |
| `components/collection-view/filter-bubble-selection` | `recipes/collection-view#FilterBubbleSelection` |
| `components/collection-view/filter-menu` | `recipes/collection-view#FilterMenu` |
| `components/collection-view/view-filter-rule-editor` | `recipes/collection-view#ViewFilterRuleEditor` |
| `components/command-palette/palette-live-entries` | `gallery/overlays#PaletteLiveEntries` |
| `components/command-palette/palette-shortcut` | `gallery/overlays#PaletteShortcut` |
| `components/command-palette/palette` | `gallery/overlays#Palette` |
| `components/dashboard-renderer/dashboard` | `recipes/dashboards#Dashboard` |
| `components/data-table/data-table-charts` | `gallery/data-table#InlineCharts` |
| `components/data-table/data-table-color-scale` | `gallery/data-table#ColorScales` |
| `components/data-table/data-table-display-menu` | `gallery/data-table#DisplayMenu` |
| `components/data-table/data-table-display` | `gallery/data-table#DisplaySettings` |
| `components/data-table/data-table-draft-transactions` | `gallery/data-table#DraftTransactions` |
| `components/data-table/data-table-images` | `gallery/data-table#ImageColumns` |
| `components/data-table/data-table-json` | `gallery/data-table#JsonCells` |
| `components/data-table/data-table-live` | `gallery/data-table#LiveUpdates` |
| `components/data-table/data-table-menu-refresh` | `gallery/data-table#MenuRefresh` |
| `components/data-table/data-table-skeleton` | `gallery/data-table#Loading` |
| `components/data-table/data-table-value-renderers` | `gallery/data-table#ValueRenderers` |
| `components/data-table/data-table-view-controls` | `gallery/data-table#ViewControls` |
| `components/data-table/data-table` | `gallery/data-table#Overview` |
| `components/dependency-timeline/dependency-timeline` | `gallery/layout#DependencyTimeline` |
| `components/diff-viewer/code-editor` | `recipes/editors#CodeEditor` |
| `components/diff-viewer/diff-bubble` | `recipes/editors#DiffBubble` |
| `components/diff-viewer/diff-drawer-loading` | `recipes/editors#DiffPanelLoading` |
| `components/diff-viewer/diff-drawer` | `recipes/editors#DiffPanel` |
| `components/diff-viewer/diff-viewer-scroll` | `recipes/editors#DiffViewerScroll` |
| `components/diff-viewer/diff-viewer` | `recipes/editors#DiffViewer` |
| `components/file-browser/column-file-browser` | `gallery/navigation#ColumnFileBrowser` |
| `components/image-viewer/image-viewer` | `gallery/data-display#ImageViewer` |
| `components/kanban-renderer/collection-badge` | `recipes/kanban#CollectionBadgeList` |
| `components/kanban-renderer/display-menu-select` | `recipes/collection-view#DisplaySelect` |
| `components/kanban-renderer/display-menu` | `recipes/kanban#DisplayMenu` |
| `components/kanban-renderer/filtered-groups` | `recipes/kanban#FilteredGroups` |
| `components/kanban-renderer/kanban-renderer-board` | `recipes/kanban#Board` |
| `components/kanban-renderer/kanban-renderer-card-gestures` | `recipes/kanban#CardGestures` |
| `components/kanban-renderer/kanban-renderer-card-stability` | `recipes/kanban#CardStability` |
| `components/kanban-renderer/kanban-renderer-card` | `recipes/kanban#Card` |
| `components/kanban-renderer/kanban-renderer-create-dialog` | `recipes/kanban#CreateDialog` (`Empty`), and `#CreateDialog<State>` for each other state |
| `components/kanban-renderer/kanban-renderer-dragging` | `recipes/kanban#Dragging` |
| `components/kanban-renderer/kanban-renderer-large-board` | `recipes/kanban#LargeBoard` |
| `components/kanban-renderer/kanban-renderer-list` | `recipes/kanban#List` |
| `components/kanban-renderer/kanban-renderer-live-options` | `recipes/kanban#LiveOptions` |
| `components/kanban-renderer/kanban-renderer-regressions` | `recipes/kanban#RegressionCases` |
| `components/kanban-renderer/kanban-renderer-scrolling` | `recipes/kanban#ColumnScrolling` |
| `components/kanban-renderer/kanban-renderer-skeleton` | `recipes/kanban#Loading` |
| `components/kanban-renderer/kanban-renderer-view-controls` | `recipes/kanban#ViewControls` |
| `components/kanban-renderer/kanban-renderer` | `recipes/kanban#Overview` |
| `components/kanban-renderer/paged-board` | `recipes/kanban#PagedBoard` |
| `components/kanban-renderer/resource-list-design` | `recipes/kanban#ResourceListDesign` |
| `components/kanban-renderer/resource-list-renderer` | `recipes/kanban#ResourceList` |
| `components/keyframe-timeline/keyframe-timeline` | `gallery/media#KeyframeTimeline` |
| `components/layout/header` | `gallery/navigation#Header` |
| `components/layout/item-section` | `gallery/layout#ItemSection` |
| `components/layout/resizable-split-layout-motion` | `gallery/layout#ResizableSplitLayoutMotion` |
| `components/layout/resizable-split-layout` | `gallery/layout#ResizableSplitLayout` |
| `components/list-row/list-row-action-menu` | `gallery/data-display#ListRowActionMenus` |
| `components/list-row/list-row-full-width` | `gallery/data-display#ListRowFullWidth` |
| `components/list-row/list-row-hover-content` | `gallery/data-display#ListRowHoverContent` |
| `components/list-row/list-row` | `gallery/data-display#ListRow` |
| `components/mermaid-renderer/mermaid-renderer` | `recipes/editors#MermaidRenderer` |
| `components/notification-center/notification-center` | `gallery/feedback#NotificationCenter` |
| `components/overlays/bubble-motion` | `gallery/overlays#BubbleMotion` |
| `components/overlays/delete-confirmation-modal` | `gallery/overlays#DeleteConfirmation` |
| `components/overlays/folder-picker-dialog` | `gallery/folder-picker`, same export names; `folder-picker-windows` → `#Windows` |
| `components/overlays/menu-selection` | `gallery/overlays#MenuSelection` |
| `components/overlays/popover-header` | `gallery/overlays#PopoverHeader` |
| `components/overlays/resource-context-menu` | `gallery/overlays#ResourceContextMenu` |
| `components/overlays/search-modal-content` | `gallery/overlays#SearchModal`, `#SearchModalWithoutSearch` |
| `components/overlays/searchable-menu` | `gallery/overlays#SearchableMenu` |
| `components/param-editor/harness-composer-controls` | `recipes/chat-composer#ComposerControls` |
| `components/param-editor/harness-model-picker` | `recipes/parameter-editor#HarnessModelPicker` |
| `components/param-editor/harness-param-editor` | `recipes/parameter-editor#HarnessRunOptions`; `InsideDialog` → `#HarnessRunOptionsInDialog` |
| `components/param-editor/inputs/action-input` | `recipes/parameter-editor#Actions` |
| `components/param-editor/inputs/color-input` | `recipes/parameter-editor#ColorInput` |
| `components/param-editor/inputs/number-input` | `recipes/parameter-editor#NumberInput` |
| `components/param-editor/inputs/resource-input` | `recipes/parameter-editor#ResourceInput` |
| `components/param-editor/inputs/selection-input` | `recipes/parameter-editor#Selection` |
| `components/param-editor/param-editor-horizontal-resources` | `recipes/parameter-editor#HorizontalResources` |
| `components/param-editor/param-editor-horizontal` | `recipes/parameter-editor#HorizontalLayout` |
| `components/param-editor/param-editor-inputs` | `recipes/parameter-editor#Inputs` |
| `components/param-editor/param-editor-inspector` | `recipes/parameter-editor#Inspector` |
| `components/param-editor/param-editor-label` | `recipes/parameter-editor#Label` |
| `components/param-editor/param-editor-multiline` | `recipes/parameter-editor#MultilineText` |
| `components/param-editor/param-editor-searchable-grouped` | `recipes/parameter-editor#SearchableGroupedSelection` |
| `components/param-editor/param-editor` | `recipes/parameter-editor#VerticalLayout` |
| `components/primitives/alert` | `gallery/feedback#Alert` |
| `components/primitives/breadcrumb` | `gallery/navigation#Breadcrumb` |
| `components/primitives/button` | `gallery/forms#Button` |
| `components/primitives/checkbox` | `gallery/forms#Checkbox` |
| `components/primitives/chip` | `gallery/data-display#Chip` |
| `components/primitives/copy-button` | `gallery/forms#CopyButton` |
| `components/primitives/delete-icon-buttons` | `gallery/forms#DeleteIconButtons` |
| `components/primitives/document-participants` | `gallery/data-display#DocumentParticipants` |
| `components/primitives/drop-indicator` | `gallery/feedback#DropIndicator` |
| `components/primitives/empty-state` | `gallery/feedback#EmptyState` |
| `components/primitives/glyph-icon` | `gallery/foundations#Glyphs` |
| `components/primitives/icon-color-picker` | `gallery/forms#IconColorPicker` |
| `components/primitives/icon-picker` | `gallery/forms#IconPicker` |
| `components/primitives/info-card` | `gallery/data-display#InfoCard` |
| `components/primitives/integration-card` | `gallery/data-display#IntegrationCard` |
| `components/primitives/loading-state` | `gallery/feedback#LoadingState` |
| `components/primitives/radio` | `gallery/forms#Radio` |
| `components/primitives/resource-badge` | `gallery/data-display#ResourceBadge` |
| `components/primitives/scroll-area` | `gallery/layout#ScrollArea` |
| `components/primitives/segmented-control` | `gallery/forms#SegmentedControl` |
| `components/primitives/session-indicator` | `gallery/feedback#SessionIndicator` |
| `components/primitives/simple-card` | `gallery/layout#SimpleCard` |
| `components/primitives/slider` | `gallery/forms#Slider` |
| `components/primitives/switch` | `gallery/forms#Switch` |
| `components/primitives/tooltip` | `gallery/overlays#Tooltip` |
| `components/primitives/workspace-badge` | `gallery/data-display#WorkspaceBadge` |
| `components/resource-activity/resource-activity` | `gallery/data-display#ResourceActivity` |
| `components/rich-text/collaborative-markdown-editor/collaborative-markdown-editor` | `recipes/markdown-editor#CollaborativeEditor` |
| `components/rich-text/lazy-markdown-editor` | `recipes/markdown-editor#LazyEditor` |
| `components/rich-text/markdown-editor/markdown-editor-collaboration` | `recipes/markdown-editor#Collaboration` |
| `components/rich-text/markdown-editor/markdown-editor-lossless` | `recipes/markdown-editor#SourcePreservation` |
| `components/rich-text/markdown-editor/markdown-editor-presence` | `recipes/markdown-editor#Presence` |
| `components/rich-text/markdown-editor/markdown-editor-tables` | `recipes/markdown-editor#Tables` |
| `components/rich-text/markdown-editor/markdown-editor` | `recipes/markdown-editor#Overview` |
| `components/rich-text/prompt-input/prompt-input-focus` | `recipes/editors#PromptEditorFocus` |
| `components/rich-text/prompt-input/prompt-input` | `recipes/editors#PromptEditor` |
| `components/rich-text/resource-activity-feed/resource-activity-feed` | `gallery/data-display#ResourceActivityFeed` |
| `components/rich-text/rich-message/rich-message-editing` | `recipes/chat-messages#RichMessageEditing` |
| `components/rich-text/rich-message/rich-message` | `recipes/chat-messages#RichMessage` |
| `components/rich-text/rich-message/streaming-motion` | `recipes/editors#StreamingMotion` |
| `components/rich-text/shared/nodes/DataTableNode` | `recipes/chat-messages#DataTableNode` |
| `components/sidenav/sidenav` | `gallery/navigation#Sidebar` |
| `components/tab-strip/linked-resources` | `gallery/navigation#LinkedResources` |
| `components/tab-strip/project-navigation` | `gallery/navigation#ProjectNavigation` |
| `components/tab-strip/window-tabs` | `gallery/navigation#WindowTabs` |
| `components/tab-strip/window-title-bar` | `gallery/navigation#WindowTitleBar` |
| `components/tag-editor/tag-editor` | `gallery/forms#TagEditor` |
| `components/terminal/terminal-session-notice` | `gallery/media#TerminalSessionFeedback` |
| `components/terminal/terminal` | `gallery/media#Terminal` |
| `components/tree-list/file-icon-theme-tree` | `gallery/tree-list#FileIconTheme` |
| `components/tree-list/tree-list-branch-navigation` | `gallery/tree-list#BranchNavigation` |
| `components/tree-list/tree-list-empty-state` | `gallery/tree-list#EmptyState` |
| `components/tree-list/tree-list-files` | `gallery/tree-list#Files` |
| `components/tree-list/tree-list-fixed-groups` | `gallery/tree-list#FixedGroups` |
| `components/tree-list/tree-list-footer` | `gallery/tree-list#Footer` |
| `components/tree-list/tree-list-groups` | `gallery/tree-list#Groups` |
| `components/tree-list/tree-list-keyboard` | `gallery/tree-list#Keyboard` |
| `components/tree-list/tree-list-measurement` | `gallery/tree-list#Measurement` |
| `components/tree-list/tree-list-menu` | `gallery/tree-list#MenuRows` |
| `components/tree-list/tree-list-motion` | `gallery/tree-list#Motion` |
| `components/tree-list/tree-list-move` | `gallery/tree-list#Move` |
| `components/tree-list/tree-list-outliner` | `gallery/tree-list#Outliner` |
| `components/tree-list/tree-list-virtual-sortable` | `gallery/tree-list#VirtualSortable` |
| `components/tree-list/tree-list` | `gallery/tree-list#Overview` |
| `components/tree-list/tree-row-tags` | `gallery/tree-list#RowTags` (width control kept) |
| `foundations/canvas-lab-merger` | `recipes/ui-canvas/frame-editor-workflow`, same exports |
| `foundations/component-controls` | `gallery/foundations#ControlStates` |
| `foundations/component-gallery` | `gallery/foundations#ComponentGallery` (was `Foundations`), `#FlatImportedPalette`; `Composites`, `Panels` → `showcases/screens` |
| `foundations/component-surfaces` | `gallery/foundations#SurfaceStates` |
| `foundations/documentation` | `recipes/ui-canvas/documentation`, same export |
| `foundations/foundations` | `gallery/foundations#Tokens` |
| `foundations/frame-parameters` | `recipes/ui-canvas/frame-parameters`, same exports |
| `foundations/interactive-previews` | `recipes/ui-canvas/interactive-frames`, same exports |
| `utils/scoped-overlays-modal-view` | `gallery/overlays#RetainedModalViews` |
| `utils/scoped-overlays` | `gallery/overlays#TriggerToggles` |
