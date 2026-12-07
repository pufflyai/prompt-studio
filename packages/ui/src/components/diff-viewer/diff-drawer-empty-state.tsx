import { EmptyState } from "@/components/primitives/empty-state";
import { ScrollArea } from "@/components/primitives/scroll-area";

export const DiffDrawerEmptyState = () => (
  <div
    className="pstdio-stack"
    style={{ height: "100%", minHeight: 0, gap: 0, backgroundColor: "var(--ui-background)" }}
  >
    <ScrollArea flex="1" minH="0" contentProps={{ p: "xs", spaceY: "xs" }}>
      <EmptyState
        title="No changes detected"
        description="Make some changes to see the diff here."
        style={{ paddingBlock: "var(--pstdio-space-sm)" }}
      />
    </ScrollArea>
  </div>
);
