import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ScopedDialog as Dialog } from "@pstdio/ui";
import { createKeyboardWorkbench } from "../../../shell/keybindings/keyboard.fixture";
import { WorkbenchKeyboardShortcutsPanel } from "../../../shell/keybindings/keyboard-shortcuts-panel";
import { WorkbenchStory } from "../../examples/workbench-story";

const meta = {
  title: "Product/Workbench/Keyboard/Keyboard",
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
  description:
    "Hold Command and Option on Mac or Control and Alt elsewhere to preview shortcuts in tooltips without widening tabs.",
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
    <Dialog.Root open>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content maxW="palette-width" w="full">
          <WorkbenchKeyboardShortcutsPanel workbench={management} />
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  ),
};
