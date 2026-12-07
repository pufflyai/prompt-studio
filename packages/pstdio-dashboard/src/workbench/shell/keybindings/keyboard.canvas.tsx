import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ScopedDialogContent } from "@pstdio/ui";
import { Dialog, DialogBackdrop } from "@ui-sdk/react/dialog";
import { WorkbenchStory } from "../../examples/workbench-story";
import { createKeyboardWorkbench } from "./keyboard.fixture";
import { WorkbenchKeyboardShortcutsPanel } from "./keyboard-shortcuts-panel";

const meta = {
  title: "UI V1/Product/Workbench/Keyboard/Keyboard",
  component: WorkbenchStory,
  fullscreen: true,
} satisfies CanvasMeta<typeof WorkbenchStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const VisiblePanels: Story = {
  id: "pstdio-workbench-reference-keyboard--visible-panels",
  args: { workbench: createKeyboardWorkbench() },
};
export const CrowdedTabs: Story = {
  id: "pstdio-workbench-reference-keyboard--crowded-tabs",
  args: { workbench: createKeyboardWorkbench(12) },
};
const shortcutPreview = createKeyboardWorkbench();
shortcutPreview.keyboard.setPreview(true);
export const ShortcutPreview: Story = {
  id: "pstdio-workbench-reference-keyboard--shortcut-preview",
  args: { workbench: shortcutPreview },
};
const menu = createKeyboardWorkbench();
menu.keyboard.open();
export const KeyboardBubble: Story = {
  id: "pstdio-workbench-reference-keyboard--keyboard-bubble",
  args: { workbench: menu },
};
export const ExpandedBubble: Story = {
  id: "pstdio-workbench-reference-keyboard--expanded-bubble",
  args: { workbench: menu },
};
const conflict = createKeyboardWorkbench();
conflict.keyboard.open();
void conflict.keyboard.press("a").then(() => conflict.keyboard.press("s"));
export const TargetSelection: Story = {
  id: "pstdio-workbench-reference-keyboard--target-selection",
  args: { workbench: conflict },
};
const management = createKeyboardWorkbench();
export const ShortcutReference: Story = {
  id: "pstdio-workbench-reference-keyboard--shortcut-reference",
  args: { workbench: management },
  render: () => (
    <Dialog open>
      <DialogBackdrop className="workbench-overlay-backdrop" />
      <ScopedDialogContent className="workbench-overlay-content" aria-label="Keyboard shortcuts" data-size="lg">
        <WorkbenchKeyboardShortcutsPanel workbench={management} />
      </ScopedDialogContent>
    </Dialog>
  ),
};
