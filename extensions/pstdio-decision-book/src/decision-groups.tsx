import { Stack } from "@chakra-ui/react";
import { KanbanRendererList, type KanbanRendererListItem as ListItem } from "@pstdio/ui/kanban-renderer";
import { Boxes, Layers, PanelsTopLeft } from "lucide-react";
import { decisionTree, type listLayout } from "./decision-list";
import type { Decision } from "./decisions";

interface Props {
  showEmpty: boolean;
  layout: ReturnType<typeof listLayout>;
  render: (row: Decision) => ListItem;
  tickets: ListItem[];
  changes: Record<string, boolean>;
  onChange: (changes: Record<string, boolean>) => void;
}
export function DecisionGroups({ layout, render, tickets, changes, onChange, showEmpty }: Props) {
  const tree = layout.groups.length
    ? decisionTree(layout.groups, render, showEmpty)
    : { items: layout.rows.map(render), expanded: {} };
  const items = [...tree.items, ...tickets];
  for (const item of items) {
    if (item.id === "Core") {
      item.statusIcon = Layers;
    } else if (item.id === "Extensions") {
      item.statusIcon = Boxes;
    } else if (item.id === "Workbench") {
      item.statusIcon = PanelsTopLeft;
    }
  }
  return (
    <Stack flex="1" minH="0" gap="0">
      <KanbanRendererList
        items={items}
        expandedGroups={{ ...tree.expanded, ...changes }}
        onExpandedGroupChange={(id, value) => onChange({ ...changes, [id]: value })}
      />
    </Stack>
  );
}
