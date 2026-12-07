import { EmptyState } from "@/components/primitives/empty-state";
import { ScrollArea } from "@/components/primitives/scroll-area";

export const DiffDrawerEmptyState = () => (
  <div
    className="pstdio-stack"
    style={{ height: "100%", minHeight: 0, gap: 0, backgroundColor: "var(--ui-background)" }}
  >
    <ScrollArea
      contentProps={{
        style: {
          padding: "var(--pstdio-space-xs)",
          display: "flex",
          flexDirection: "column",
          gap: "var(--pstdio-space-xs)",
        },
      }}
      style={{ flex: 1, minHeight: 0 }}
    >
      <EmptyState
        title="No changes detected"
        description="Make some changes to see the diff here."
        style={{ paddingBlock: "var(--pstdio-space-sm)" }}
      />
    </ScrollArea>
  </div>
);
