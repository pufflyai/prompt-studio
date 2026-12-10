import { Button, HStack, Kbd } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { PaletteShortcut } from "@/components/command-palette/palette-shortcut";
import { Tooltip } from "@/components/primitives/tooltip";
import { createExamples } from "../../create-examples";

const meta = {
  component: PaletteShortcut,
  args: { binding: "Alt+Shift+N" },
} satisfies CanvasMeta<typeof PaletteShortcut>;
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
        <HStack>
          <span>New note</span>
          <PaletteShortcut {...args} />
        </HStack>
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
        <HStack>
          <span>Open search</span>
          <HStack gap="shortcut-key-gap">
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </HStack>
        </HStack>
      }
    >
      <Button>Open search</Button>
    </Tooltip>
  ),
};

export const PaletteShortcutExamples = createExamples(meta, { Inline, Sequence, ArrowKeys, InTooltip, KeysInTooltip });
