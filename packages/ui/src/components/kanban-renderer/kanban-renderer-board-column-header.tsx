import { Button } from "@ui-sdk/react/button";
import { MoreHorizontal, Plus } from "lucide-react";
import { ResourceActionMenu } from "@/components/overlays/resource-action-menu";
import { getIconComponent } from "@/components/primitives/icon-options";
import { Tooltip } from "@/components/primitives/tooltip";
import type { KanbanRendererBoardColumn } from "./kanban-renderer-board";

interface ColumnHeaderProps {
  column: KanbanRendererBoardColumn;
  onCreateStart?: (columnId: string) => void;
  onColumnAction?: (columnId: string, actionId: string) => Promise<void> | void;
}

export const ColumnHeader = (props: ColumnHeaderProps) => {
  const { column, onCreateStart, onColumnAction } = props;
  const StatusIcon = getIconComponent(column.icon);
  const color = `var(--pstdio-tag-${column.color ?? "gray"}, var(--ui-muted-foreground))`;

  return (
    <div className="pstdio-kanban-column-header">
      <span className="pstdio-kanban-column-icon" data-testid="column-status-icon" style={{ color }} aria-hidden>
        <StatusIcon />
      </span>
      <span className="pstdio-kanban-column-label">{column.label}</span>
      <span className="pstdio-kanban-count">
        {column.count ?? (column.totalCount ? `${column.items.length} of ${column.totalCount}` : column.items.length)}
      </span>

      <div className="pstdio-kanban-column-actions">
        {column.canCreate && onCreateStart && (
          <Tooltip content={column.createLabel ?? "Create new row"}>
            <Button
              data-variant="outline"
              data-size="2xs"
              onClick={() => onCreateStart(column.id)}
              aria-label={column.createLabel ?? "Create row"}
            >
              <Plus size={12} aria-hidden />
            </Button>
          </Tooltip>
        )}
        {column.actions.length > 0 && (
          <ResourceActionMenu
            contentMinWidth="180px"
            actions={column.actions.map((action) => ({
              key: action.id,
              label: action.label,
              icon: <action.icon size={16} />,
              onSelect: () => void onColumnAction?.(column.id, action.id),
            }))}
          >
            <Button data-variant="ghost" data-size="2xs" aria-label={`Column actions for ${column.label}`}>
              <MoreHorizontal size={12} aria-hidden />
            </Button>
          </ResourceActionMenu>
        )}
      </div>
    </div>
  );
};
