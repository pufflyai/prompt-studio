import { Button, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { createCanvasExampleNavigator } from "@/docs/canvas-example-navigator";

const items = Array.from({ length: 24 }, (_, index) => `Scrollable row ${index + 1}`);
const layeredItems = Array.from({ length: 16 }, (_, index) => `Layered row ${index + 1}`);
const meta: CanvasMeta<typeof ScrollArea> = {
  title: "UI V1/Design system/Components/Layout/Scroll area",
  component: ScrollArea,
  description: "Shared scrolling surface. The default xs size uses a 2px thumb with an 8px pointer target.",
  decorators: [
    (Story) => (
      <div style={{ backgroundColor: "var(--ui-background)", maxWidth: "560px", padding: "var(--pstdio-space-2xl)" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    style: { maxHeight: "14rem", border: "1px solid var(--pstdio-border-subtle)", borderRadius: "var(--ui-radius)" },
    contentProps: {
      style: {
        display: "flex",
        flexDirection: "column",
        padding: "var(--pstdio-space-sm)",
        gap: "var(--pstdio-space-xs)",
      },
    },
  },
};
export default {
  title: "UI V1/Design system/Components/Layout/Scroll area",
  description: "Shared scrolling surface. The default xs size uses a 2px thumb with an 8px pointer target.",
  fullscreen: true,
};
type Story = CanvasFrame<typeof ScrollArea>;
const Vertical: Story = {
  id: "components-layout-scroll-area--vertical",
  render: (args) => (
    <ScrollArea {...args}>
      {items.map((item) => (
        <Text key={item} textStyle="paragraph/S/regular">
          {item}
        </Text>
      ))}
    </ScrollArea>
  ),
};
const Focused: Story = {
  id: "components-layout-scroll-area--focused",
  ...Vertical,
};
const BothDirections: Story = {
  id: "components-layout-scroll-area--both-directions",
  args: {
    showHorizontalScrollbar: true,
    style: { maxHeight: "14rem", maxWidth: "24rem" },
    contentProps: {
      style: { minWidth: "42rem", padding: "var(--pstdio-space-sm)" },
    },
  },
  render: (args) => (
    <ScrollArea {...args}>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)" }}>
        {items.slice(0, 12).map((item) => (
          <Text key={item} textStyle="paragraph/S/regular">
            {item} with extra content to demonstrate horizontal scrolling.
          </Text>
        ))}
      </div>
    </ScrollArea>
  ),
};
const LayeredRows: Story = {
  id: "components-layout-scroll-area--layered-rows",
  args: {
    showHorizontalScrollbar: true,
    style: { maxHeight: "12rem", maxWidth: "24rem" },
    contentProps: {
      style: { minWidth: "42rem" },
    },
  },
  render: (args) => (
    <ScrollArea {...args}>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        {layeredItems.map((item) => (
          <div
            key={item}
            data-testid="scroll-area-layered-row"
            style={{
              position: "relative",
              zIndex: "1",
              backgroundColor: "var(--ui-background)",
              borderWidth: "1px",
              borderStyle: "solid",
              borderColor: "var(--pstdio-border-subtle)",
              paddingInline: "var(--pstdio-space-lg)",
              paddingBlock: "var(--pstdio-space-md)",
            }}
          >
            <Text textStyle="paragraph/S/regular">{item} with enough content to require horizontal scrolling.</Text>
          </div>
        ))}
      </div>
    </ScrollArea>
  ),
};
const GrowingNestedScrollAreas = () => {
  const [rowCount, setRowCount] = useState(24);
  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
      <Button size="xs" onClick={() => setRowCount((count) => count + 24)}>
        Add rows
      </Button>
      <ScrollArea contentProps={{ style: { padding: "var(--pstdio-space-sm)" } }} style={{ height: "14rem" }}>
        <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
          <ScrollArea showHorizontalScrollbar style={{ height: "8rem" }}>
            <div className="pstdio-stack" style={{ minWidth: "42rem", gap: 0 }}>
              {Array.from({ length: rowCount }, (_, index) => (
                <Text key={index} textStyle="paragraph/S/regular">
                  Nested row {index + 1} with enough content to scroll in both directions.
                </Text>
              ))}
            </div>
          </ScrollArea>
          {items.map((item) => (
            <Text key={item} textStyle="paragraph/S/regular">
              {item}
            </Text>
          ))}
        </div>
      </ScrollArea>
    </div>
  );
};
const GrowingNested: Story = {
  id: "components-layout-scroll-area--growing-nested",
  render: () => <GrowingNestedScrollAreas />,
};

const Examples = createCanvasExampleNavigator(meta, { Vertical, Focused, BothDirections, LayeredRows, GrowingNested });
const ExamplePage = { name: "Explore", render: () => <Examples /> };

export { ExamplePage as Vertical };
