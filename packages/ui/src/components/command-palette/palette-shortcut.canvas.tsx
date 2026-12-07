import { Button, Kbd } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Tooltip } from "../primitives/tooltip";
import { PaletteShortcut } from "./palette-shortcut";

const meta = {
  title: "UI V1/Design system/Components/Overlays/Palette/Shortcut",
  component: PaletteShortcut,
  args: { binding: "Alt+Shift+N" },
} satisfies CanvasMeta<typeof PaletteShortcut>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Inline: Story = {
  id: "components-paletteshortcut--inline",
};
export const Sequence: Story = {
  id: "components-paletteshortcut--sequence",
  args: { binding: ["Mod+K", "Mod+S"] },
};
export const ArrowKeys: Story = {
  id: "components-paletteshortcut--arrow-keys",
  args: { binding: ["ArrowLeft", "ArrowUp", "ArrowDown", "ArrowRight"] },
};
export const InTooltip: Story = {
  id: "components-paletteshortcut--in-tooltip",
  render: (args) => (
    <Tooltip
      open
      content={
        <div className="pstdio-row">
          <span>New note</span>
          <PaletteShortcut {...args} />
        </div>
      }
    >
      <Button>New note</Button>
    </Tooltip>
  ),
};
export const KeysInTooltip: Story = {
  id: "components-paletteshortcut--keys-in-tooltip",
  render: () => (
    <Tooltip
      open
      content={
        <div className="pstdio-row">
          <span>Open search</span>
          <div className="pstdio-row" style={{ gap: "1px" }}>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </div>
        </div>
      }
    >
      <Button>Open search</Button>
    </Tooltip>
  ),
};
