import { Badge, Button, Text } from "@chakra-ui/react";
import { LayoutGrid, List, MessageSquare } from "lucide-react";
import { useState } from "react";
import { KanbanRendererBoard } from "@/components/kanban-renderer/kanban-renderer-board";
import { KanbanRendererList } from "@/components/kanban-renderer/kanban-renderer-list";

interface PlannerPreviewProps {
  openCount: number;
  onOpen: () => void;
}

export function PlannerPreview({ openCount, onOpen }: PlannerPreviewProps) {
  const [mode, setMode] = useState<"board" | "list">("board");
  const title = "Review ticket changes with an agent";
  const customSlots = [
    <Badge key="comments" variant="chip" aria-label={`${openCount} open comments`}>
      <MessageSquare />
      {openCount}
    </Badge>,
  ];
  return (
    <div
      className="pstdio-stack"
      style={{
        height: "100%",
        minHeight: 0,
        gap: 0,
        backgroundColor: "var(--ui-background)",
        color: "var(--ui-foreground)",
      }}
    >
      <div
        className="pstdio-row"
        style={{
          padding: "var(--pstdio-space-lg)",
          justifyContent: "space-between",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
        }}
      >
        <Text textStyle="label/M/medium">Planner</Text>
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)" }}>
          <Button size="xs" variant={mode === "board" ? "subtle" : "ghost"} onClick={() => setMode("board")}>
            <LayoutGrid />
            Board
          </Button>
          <Button size="xs" variant={mode === "list" ? "subtle" : "ghost"} onClick={() => setMode("list")}>
            <List />
            List
          </Button>
          <Button size="xs" variant="primary" onClick={onOpen}>
            Open PS-118
          </Button>
        </div>
      </div>
      <div style={{ flex: "1", minHeight: 0 }}>
        {mode === "board" ? (
          <KanbanRendererBoard
            columns={[
              {
                id: "backlog",
                label: "Backlog",
                canCreate: false,
                actions: [],
                items: [{ id: "PS-118", cardProps: { eyebrow: "PS-118", title, customSlots, onClick: onOpen } }],
              },
            ]}
          />
        ) : (
          <KanbanRendererList items={[{ id: "PS-118", eyebrow: "PS-118", title, customSlots }]} onItemClick={onOpen} />
        )}
      </div>
    </div>
  );
}
