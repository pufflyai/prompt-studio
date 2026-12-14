import { Stack } from "@chakra-ui/react";
import { KanbanRendererList, type KanbanRendererListItem as ListItem } from "@pstdio/ui/kanban-renderer";
import { Boxes, Layers } from "lucide-react";
import { useState } from "react";
import { bookGroups, decisionTree, newest } from "./decision-list";
import type { Decision } from "./decisions";

interface Props {
  rows: Decision[];
  mode?: string;
  reveal: boolean;
  render: (row: Decision) => ListItem;
  tickets: ListItem[];
}
export function DecisionGroups({ rows, mode, reveal, render, tickets }: Props) {
  const [changes, set] = useState<Record<string, boolean>>({});
  const { items, expanded } = mode
    ? decisionTree(bookGroups(rows, mode), render, reveal)
    : { items: [...rows.sort(newest).map(render), ...tickets], expanded: {} };
  for (const item of items) {
    if (item.id === "Core") item.statusIcon = Layers;
    if (item.id === "Extensions") item.statusIcon = Boxes;
  }
  const closed = Object.fromEntries(
    [...rows.map((row) => row.id), ...tickets.map((ticket) => ticket.id)].map((id) => [id, false]),
  );
  return (
    <Stack
      flex="1"
      minH="0"
      gap="0"
      css={{
        // Only preview children wrap. The renderer measures the resulting row height.
        '& [id^="decision-preview-"]': {
          height: "auto",
          py: "sm",
          color: "fg.muted",
          "& p": { whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
        },
      }}
    >
      <KanbanRendererList
        items={items}
        expandedGroups={{ ...closed, ...expanded, ...changes }}
        onExpandedGroupChange={(id, value) => set((prev) => ({ ...prev, [id]: value }))}
      />
    </Stack>
  );
}
