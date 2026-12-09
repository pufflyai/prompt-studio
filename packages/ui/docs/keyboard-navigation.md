# Keyboard navigation parity with UI SDK

This audit compares the keyboard behaviour of `@pstdio/ui` composites with the UI SDK behaviour layer (`@ui-sdk/core` `createRovingFocus`, `createTypeahead`, `createFocusRecovery`, `createListbox`, Tabs, Tree and Segmented control) and with the Prompt Studio composites rebuilt on it in `packages/ui-core`.

## Shared behaviour

[`src/utils/roving-focus.ts`](../src/utils/roving-focus.ts) is the one helper for composites that are not Chakra or Zag parts:

- `useRovingFocus` gives a group one Tab stop, moves real focus with the arrows (following orientation and the Chakra locale direction), Home, End, PageUp and PageDown, and finds an item by typing its name. It skips disabled items, ignores Alt, Control and Command presses, and moves focus to a neighbour when the focused item is removed.
- `getRovingTarget`, `findTypeaheadMatch` and `findRecoveryTarget` are the pure rules behind it, so composites with their own focus model (tree list, kanban, palette) share them.
- PageUp and PageDown move ten items, and a type-ahead query ends after 500 ms, as in UI SDK.

Chakra Tabs, Menu, Dialog, Tooltip and Popover already follow the UI SDK model through Zag and are left to Zag. Focus rings use `:focus-visible` through the recipes' `focusVisibleRing`.

## Comparison

| Component | Behaviour today | UI SDK behaviour | Gap | Fixed |
| --- | --- | --- | --- | --- |
| `WindowTabs` (`tab-strip/window-tabs`) | One Tab stop; arrows select and wrap; Home, End; Delete closes; Alt+Arrow reorders. Arrows ignored RTL; every close button was an extra Tab stop. | Tabs: one stop, arrows follow direction, Delete closes, close button out of the Tab order (`ui-core` `ClosableTabs`), Alt+Arrow reorder follows direction. | RTL arrows and reorder; close buttons in Tab order. | yes |
| `WindowTabs` Space/Enter | dnd-kit's keyboard sensor picks the tab up on Space or Enter. | Tabs select on focus; reorder only with Alt+Arrow or pointer. | Space starts a keyboard drag that arrows then steer. | no (drag contract; see follow-ups) |
| `CollectionViewTabs` | Chakra Tabs (Zag): roving, direction-aware arrows, Home, End. Alt+Arrow reorder ignored RTL. | Same, with direction-aware reorder. | RTL reorder. | yes |
| `TreeList` | One Tab stop; Up, Down, Home, End; Right/Left open, enter, close and leave branches; Shift+Arrow ranges; Alt+Arrow reorder; virtual rows focus after mount; reparented rows keep focus. | Tree: as before, plus PageUp/PageDown, type-ahead, Left/Right mirrored in RTL, focus recovery to a neighbour. | No type-ahead, no PageUp/PageDown, no RTL, focus fell to `<body>` when the focused row was removed. | yes |
| `KanbanRenderer` board columns | Every card and group header was a Tab stop; Up, Down, Home, End inside a column; Enter/Space open. | One Tab stop per group, arrows between groups, PageUp/PageDown, focus recovery. | Many Tab stops; no Left/Right between columns; no paging; focus lost when a card left the column. | yes |
| `KanbanRenderer` card move | Pointer drag; consumer context-menu actions. | `ui-core` cards have a Move menu; `createTransfer` moves with the keyboard. | No built-in keyboard move between columns. | no |
| `KanbanRenderer` list view | `ListRow` per item; every row a Tab stop; no arrows. | Listbox or tree navigation, Alt+Arrow reorder (`ui-core` list). | No roving focus or arrows. | no |
| `DataTable` rows | Rows with `onRowClick` responded to the pointer only. | `ui-core` rows take focus and open with Enter; `createGridFocus` for cells. | Clickable rows unreachable by keyboard. | yes (one Tab stop, Up/Down/Home/End/PageUp/PageDown, Enter/Space) |
| `DataTable` cells and edit mode | Each editable cell is a Tab stop; Enter/Space edits; Escape cancels. | Grid focus: one stop, arrows between cells. | No grid navigation. | no |
| `DataTable` column headers | dnd-kit keyboard reorder; resize handle Left/Right/Home. | Same, with Left/Right mirrored in RTL (`ui-core`). | Resize keys ignore RTL. | no |
| `SegmentedControl` (primitives) | `group` of `aria-pressed` buttons; every option a Tab stop; no arrows. | Radio group: one stop, arrows (direction-aware, wrapping) choose, Home/End, disabled skipped. | No roving focus or arrows. | yes (`radiogroup`/`radio`) |
| `SegmentedInput` (param editor) | Same as above. | Same as above. | Same as above. | yes |
| `IconPickerGrid` | 8-column grid of buttons; every icon a Tab stop. | Grid roving focus by cell and row, type-ahead. | Many Tab stops; no arrows. | yes |
| `Breadcrumb` | Links removed the outline for `:focus` and `:focus-visible`. | Visible ring for keyboard focus only. | Keyboard focus invisible. | yes |
| `Palette` (command palette) | Input keeps focus; Up/Down move and clamp; Enter runs; Escape clears then closes. | Listbox with virtual focus: Up/Down wrap, PageUp/PageDown move ten, Home/End/typing stay with the input. | No wrap, no paging. | yes |
| `Palette` ARIA | Options carry `aria-selected`; the input has no `aria-activedescendant`. | Input points at the highlighted option. | Screen readers do not follow the highlight. | no |
| `FolderPickerList` | Folder `option` rows without a `listbox`; every folder a Tab stop. | Listbox: one stop, arrows, paging, type-ahead. | Missing listbox, roving focus and type-ahead. | yes |
| Chat question steps (`QuestionPromptControls`) | `tablist` of step buttons; every step a Tab stop; no arrows. | Tabs: one stop, arrows, Home/End select. | No roving focus or arrows. | yes |
| `ChatOutline` | Up, Down, Home, End; Tab and Shift+Tab also move between turns and leave at the ends. | One Tab stop, arrows only. | Tab walks every turn. | no (browser-tested product contract in `chat-outline.p1.spec.ts`) |
| Menus (`ResourceContextMenu`, `ResourceActionMenu`, `SearchableMenu`, `ListRowMenu`, `SelectionMenu`, display and filter menus) | Zag Menu: arrows, Home, End, type-ahead, Enter/Space, Escape returns focus to the trigger, submenus with arrows; Shift+F10 and the ContextMenu key open context menus. | Menu. | None found. | n/a |
| Dialogs (`DeleteConfirmationModal`, `FolderPickerDialog`, rename and create dialogs, palette) | Zag Dialog: initial focus, focus trap, Escape, focus returns to the trigger; Mod+Enter accepts (`dialog-accept-shortcut`). | Dialog. | None found. | n/a |
| `ListRow` | Single row: Enter/Space activate; Shift+F10 menu; inline actions keep their keys. | Item behaviour inside a list. | None at row level; lists that compose rows own roving focus. | n/a |
| `ResizableSplitLayout` handle | `separator`; arrows resize by 24 px; Home collapses or minimises; End maximises. | Splitter with direction-aware arrows. | Left/Right not mirrored in RTL. | no |
| `DashboardRenderer` grid | Focused widget moves and resizes with arrows; Escape cancels. | `createMove`/`createResize` with direction-aware arrows. | RTL not mirrored. | no |
| `KeyframeTimeline` scrubber | `slider`: Left/Right step a frame (Shift ×10); Home/End. | Slider: also Up/Down and PageUp/PageDown, mirrored in RTL. | Up/Down, PageUp/PageDown and RTL missing. | no |

**Summary:** 25 rows across 19 composites (menus and dialogs each counted as one family). 22 rows had gaps: 12 are fixed and 10 remain, listed below. Three rows had no gap.

## Remaining gaps

- `WindowTabs` Space/Enter keyboard drag: changing it removes dnd-kit's keyboard sort, which `window-tab-reordering.p1.spec.ts` may exercise. Needs a product decision.
- Kanban keyboard card move and list view roving focus: the list view is virtualized and shares `ListRow`; it needs the same roving wiring as the board.
- Data table cell grid navigation: a `createGridFocus`-style grid touches edit mode, selection and context menus.
- Palette `aria-activedescendant`: needs ids on `PaletteList` rows and wiring through `SearchModalContent`.
- Chat outline Tab behaviour: covered by a browser spec as intended behaviour.
- RTL for the split handle, dashboard grid, data-table resize handle and keyframe scrubber, and slider paging keys.

## Tests

Keyboard tests use [`src/test-utils/keyboard.tsx`](../src/test-utils/keyboard.tsx), which renders with `react-test-renderer`, bubbles key events through host elements, and tracks focus on a small fake document. Emotion's server build drops refs on Chakra elements, so tests of Chakra components assert Tab stops, ARIA state and callbacks; the roving helper's tests assert real focus moves and recovery with plain elements.
