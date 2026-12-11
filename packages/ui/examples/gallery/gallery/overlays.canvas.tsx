import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { BubbleMotionExamples } from "./overlays/bubble-motion";
import { DeleteConfirmationModalExamples } from "./overlays/delete-confirmation-modal";
import { MenuSelectionExamples } from "./overlays/menu-selection";
import { PaletteExamples } from "./overlays/palette";
import { PaletteLiveEntriesExamples } from "./overlays/palette-live-entries";
import { PaletteShortcutExamples } from "./overlays/palette-shortcut";
import { PopoverHeaderExamples } from "./overlays/popover-header";
import { ResourceContextMenuExamples } from "./overlays/resource-context-menu";
import { ScopedOverlaysExamples } from "./overlays/scoped-overlays";
import { ScopedOverlaysModalViewExamples } from "./overlays/scoped-overlays-modal-view";
import { searchModalStates } from "./overlays/search-modal-content";
import { SearchableMenuExamples } from "./overlays/searchable-menu";
import { TooltipExamples } from "./overlays/tooltip";

export default {
  title: "Design system/Gallery/Overlays",
  description: "Menus, dialogs, the command palette, tooltips, and retained modal views.",
} satisfies CanvasMeta;

export const BubbleMotion = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={BubbleMotionExamples} />,
} satisfies CanvasFrame;

export const DeleteConfirmation = {
  name: "Delete confirmation modal",
  render: () => <Gallery title="Delete confirmation modal" example={DeleteConfirmationModalExamples} />,
} satisfies CanvasFrame;

export const MenuSelection = {
  description:
    "Clipped dropdown labels reveal their complete text on hover or keyboard focus. Short labels need no tooltip; opening the menu dismisses its label tooltip. Saved versions demonstrates bounded scrolling and Home/End keyboard navigation with focused rows kept in view.",
  render: () => <Gallery title="Menu selection" example={MenuSelectionExamples} />,
} satisfies CanvasFrame;

export const MenuSelectionPaleSelection = {
  name: "Menu selection · pale selection",
  defaultTheme: "vscode-flat-dark",
  render: () => <Gallery title="Menu selection · pale selection" example={MenuSelectionExamples} />,
} satisfies CanvasFrame;

export const Palette = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={PaletteExamples} />,
} satisfies CanvasFrame;

export const PaletteShortcut = {
  render: () => <Gallery title="Palette shortcut" example={PaletteShortcutExamples} />,
} satisfies CanvasFrame;

export const PaletteLiveEntries = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={PaletteLiveEntriesExamples} />,
} satisfies CanvasFrame;

export const PopoverHeader = {
  render: () => <Gallery title="Popover header" example={PopoverHeaderExamples} />,
} satisfies CanvasFrame;

export const ResourceContextMenu = {
  description:
    "Right-click menu for resource and Sidenav actions. Menus taller than the space left in the viewport scroll inside the menu.",
  render: () => <Gallery title="Resource context menu" example={ResourceContextMenuExamples} />,
} satisfies CanvasFrame;

export const SearchModal = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={searchModalStates.Searchable} />,
} satisfies CanvasFrame;

export const SearchModalWithoutSearch = {
  name: "Search modal · without search",
  fullscreen: true,
  render: () => <Gallery fullscreen example={searchModalStates.WithoutSearch} />,
} satisfies CanvasFrame;

export const SearchableMenu = {
  description:
    "Searchable selection menu for switching between local option sets. RULE: Menu item subtitles must add distinct context and never contain the same information as the title.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={SearchableMenuExamples} />,
} satisfies CanvasFrame;

export const Tooltip = {
  description:
    "Tooltips wait 380 ms on the first hover. Pass overflowRef for a label tooltip that is useful only when its text is clipped. The tooltip updates when the label or its available width changes. Keyboard focus uses the shared tooltip behavior.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={TooltipExamples} />,
} satisfies CanvasFrame;

export const RetainedModalViews = {
  description: "Views inside a modal own popup visibility; a deeper modal retains its own popup focus owner.",
  render: () => <Gallery title="Retained modal views" example={ScopedOverlaysModalViewExamples} />,
} satisfies CanvasFrame;

export const TriggerToggles = {
  description:
    "Click a trigger again to close its overlay. Clicking an outside input closes the menu and keeps input focus.",
  render: () => <Gallery title="Trigger toggles" example={ScopedOverlaysExamples} />,
} satisfies CanvasFrame;
