import { Box, Button, useSlotRecipe } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { createCanvasExampleNavigator } from "@/docs/canvas-example-navigator";
import { ListRow } from "../list-row/list-row";
import { DropIndicator } from "./drop-indicator";

const meta = {
  title: "UI V1/Design system/Components/Feedback/Drop indicator",
  component: DropIndicator,
  render: (args) => (
    <Box position="relative" w="64" h="12" layerStyle="tabDropZone">
      <DropIndicator {...args} />
    </Box>
  ),
} satisfies CanvasMeta<typeof DropIndicator>;
export default {
  title: "UI V1/Design system/Components/Feedback/Drop indicator",
  fullscreen: true,
};
type Story = CanvasFrame<typeof meta>;
const Horizontal: Story = {
  id: "components-drop-indicator--horizontal",
  args: { orientation: "horizontal", style: { bottom: 0 } },
};
const Vertical: Story = {
  id: "components-drop-indicator--vertical",
  args: { orientation: "vertical", style: { left: 0 } },
};

const SurfaceFeedback = () => {
  const [active, setActive] = useState(true);
  const status = useSlotRecipe({ key: "statusBar" })();
  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
      <p>
        Existing panels show an outline only when targeted. Panel alignment and insertion marks stay compact and
        borderless. Widgets and bubble alignment use matching 6px dots, the same thickness as panel drop indicators.
        Drop areas keep their original size and share the floating-panel drop colors.
      </p>
      <Button onClick={() => setActive((value) => !value)}>{active ? "Show idle" : "Show active"}</Button>
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-2xl)", alignItems: "start" }}>
        <div className="pstdio-stack">
          <p>Drop onto an existing panel</p>
          <Box position="relative" boxSize="24" layerStyle={active ? "tabDropZone" : undefined} />
          <p>Widget landing</p>
          <Box
            position="relative"
            boxSize="24"
            layerStyle="widgetDropIndicator"
            data-drop-active={active || undefined}
          />
          <p>Panel edge</p>
          <Box
            position="relative"
            w="3"
            h="24"
            data-orientation="vertical"
            layerStyle="panelDropZone"
            data-drop-active={active || undefined}
          />
        </div>
        <div className="pstdio-stack">
          <p>Floating panel</p>
          <Box layerStyle="panelSnapIndicator" data-drop-active={active || undefined} />
          <p>Bubble</p>
          <Box layerStyle="panelSnapIndicator" data-drop-surface="bubble" data-drop-active={active || undefined} />
        </div>
        <div className="pstdio-stack">
          <p>Status widget</p>
          <div
            style={{
              position: "relative",
              width: "calc(var(--ui-spacing) * 24)",
              height: "calc(var(--ui-spacing) * 12)",
            }}
          >
            <Box css={status.placeholder} w="full" />
          </div>
          <p>List insertion</p>
          <div
            style={{
              position: "relative",
              width: "calc(var(--ui-spacing) * 24)",
              height: "calc(var(--ui-spacing) * 6)",
            }}
          >
            <DropIndicator orientation="horizontal" style={{ bottom: 0 }} />
          </div>
          <p>Selected row</p>
          <Box layerStyle={active ? "dropTarget" : undefined}>
            <ListRow id="drop-preview" label="Drop into this row" isSelected />
          </Box>
        </div>
      </div>
    </div>
  );
};
const Surfaces: Story = { id: "components-drop-indicator--surfaces", render: SurfaceFeedback };
const Examples = createCanvasExampleNavigator(meta, { Horizontal, Vertical, Surfaces });
const ExamplePage = { name: "Explore", render: () => <Examples /> };

export { ExamplePage as Horizontal };
