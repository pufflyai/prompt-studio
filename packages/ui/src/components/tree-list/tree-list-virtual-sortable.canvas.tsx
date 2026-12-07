import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useRef, useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { TreeList } from "./tree-list";
import type { TreeListSection } from "./tree-list.types";

const VirtualSortableTree = () => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [lastOpened, setLastOpened] = useState("");
  const [sections, setSections] = useState<TreeListSection[]>([
    {
      id: "sessions",
      label: "Sessions",
      nodes: Array.from({ length: 1000 }, (_, index) => ({
        id: `session-${index + 1}`,
        label: `Session ${index + 1}`,
        isNavigable: true,
      })),
    },
  ]);
  return (
    <div className="pstdio-stack" style={{ width: "calc(var(--ui-spacing) * 80)", gap: "var(--pstdio-space-lg)" }}>
      <p>Opened: {lastOpened}</p>
      <ScrollArea viewportRef={scrollRef} style={{ height: "24rem" }}>
        <TreeList
          virtualize
          draggable
          scrollRef={scrollRef}
          sections={sections}
          expandedSectionIds={["sessions"]}
          rowVariant="compact"
          onNavigate={(event) => setLastOpened(event.nodeId)}
          onReorderNodes={(sectionId, ids) =>
            setSections((current) =>
              current.map((section) =>
                section.id === sectionId
                  ? { ...section, nodes: ids.map((id) => section.nodes.find((node) => node.id === id)!) }
                  : section,
              ),
            )
          }
        />
      </ScrollArea>
    </div>
  );
};
const meta = {
  title: "UI V1/Design system/Components/Data display/Tree list/Virtual sortable",
  component: VirtualSortableTree,
} satisfies CanvasMeta<typeof VirtualSortableTree>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const LargeSessions: Story = {
  id: "components-data-display-tree-list-virtual-sortable--large-sessions",
};
export const ReorderVisibleRows: Story = {
  id: "components-data-display-tree-list-virtual-sortable--reorder-visible-rows",
};
const VirtualSections = () => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [ids, setIds] = useState(["Files", "Sessions"]);
  return (
    <div style={{ width: "calc(var(--ui-spacing) * 80)" }}>
      <ScrollArea viewportRef={scrollRef} style={{ height: "16rem" }}>
        <TreeList
          virtualize
          draggable
          scrollRef={scrollRef}
          sections={ids.map((id) => ({ id, label: id, nodes: [{ id: `${id}-row`, label: `${id} row` }] }))}
          expandedSectionIds={ids}
          onReorderSections={setIds}
        />
      </ScrollArea>
    </div>
  );
};
export const ReorderSections: Story = {
  id: "components-data-display-tree-list-virtual-sortable--reorder-sections",
  render: () => <VirtualSections />,
};
const VirtualGroups = () => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [orders, setOrders] = useState<Record<string, string[]>>({ navigation: ["search"], research: [] });
  return (
    <div style={{ width: "calc(var(--ui-spacing) * 80)" }}>
      <ScrollArea viewportRef={scrollRef} style={{ height: "16rem" }}>
        <TreeList
          virtualize
          draggable
          scrollRef={scrollRef}
          sections={[
            { id: "navigation", nodes: orders.navigation.map((id) => ({ id, label: "Search" })) },
            { id: "research", label: "Research", nodes: orders.research.map((id) => ({ id, label: "Search" })) },
          ]}
          expandedSectionIds={["research"]}
          onReorderNodes={(sectionId, ids) => setOrders((current) => ({ ...current, [sectionId]: ids }))}
        />
      </ScrollArea>
    </div>
  );
};
export const MoveIntoGroup: Story = {
  id: "components-data-display-tree-list-virtual-sortable--move-into-group",
  render: () => <VirtualGroups />,
};
