import { Button } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useRef, useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { TreeList } from "./tree-list";

const meta: CanvasMeta<typeof TreeList> = {
  title: "UI V1/Design system/Components/Data display/Tree list/Measurement",
  component: TreeList,
};
export default meta;
type Story = CanvasFrame<typeof TreeList>;
const MeasuredRowsStory = () => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  return (
    <div className="pstdio-stack" style={{ width: "calc(var(--ui-spacing) * 80)", gap: "var(--pstdio-space-lg)" }}>
      <Button onClick={() => setCount(100)}>Add sessions</Button>
      <ScrollArea viewportRef={scrollRef} style={{ height: "16rem" }}>
        <TreeList
          virtualize
          scrollRef={scrollRef}
          rowVariant="compact"
          expandedSectionIds={["sessions"]}
          sections={[
            {
              id: "sessions",
              label: "Sessions",
              nodes: Array.from({ length: count }, (_, index) => ({
                id: `session-${index}`,
                label: `Session ${index + 1}`,
                isNavigable: true,
              })),
            },
          ]}
        />
      </ScrollArea>
    </div>
  );
};
export const AddedRows: Story = {
  id: "components-data-display-tree-list-measurement--added-rows",
  render: () => <MeasuredRowsStory />,
};
const rowIds = Array.from({ length: 12 }, (_, index) => `row-${index}`);
// Retained workbench panels hide with display: none, so a virtual list must survive having no size.
const HiddenRowsStory = () => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);
  return (
    <div className="pstdio-stack" style={{ width: "calc(var(--ui-spacing) * 80)", gap: "var(--pstdio-space-lg)" }}>
      <Button onClick={() => setHidden((value) => !value)}>{hidden ? "Show list" : "Hide list"}</Button>
      <div style={{ display: hidden ? "none" : "block" }}>
        <ScrollArea viewportRef={scrollRef} style={{ height: "24rem" }}>
          <TreeList
            virtualize
            scrollRef={scrollRef}
            rowVariant="compact"
            expandedSectionIds={["channels"]}
            sections={[
              {
                id: "channels",
                label: "Channels",
                nodes: rowIds.map((id, index) => ({ id, label: `Channel ${index + 1}`, isNavigable: true })),
              },
            ]}
          />
        </ScrollArea>
      </div>
    </div>
  );
};
export const HiddenAndShown: Story = {
  id: "components-data-display-tree-list-measurement--hidden-and-shown",
  render: () => <HiddenRowsStory />,
};
