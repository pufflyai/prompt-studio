import { Button } from "@ui-sdk/react/button";
import { X } from "lucide-react";
import { ResourceActionMenu } from "../overlays/resource-action-menu";
import type { DataTableSelectionAction, RowData } from "./types";

interface SelectionToolbarProps {
  selectedCount: number;
  totalCount: number;
  onClearSelection: () => void;
  onSelectAll: () => void;
  actions: DataTableSelectionAction[];
  selectedRows: RowData[];
}

export function SelectionToolbar(props: SelectionToolbarProps) {
  const { selectedCount, totalCount, onClearSelection, onSelectAll, actions, selectedRows } = props;
  const actionLabel = actions.length === 1 ? actions[0]?.label : "Actions";

  return (
    <div className="pstdio-table-selection-position">
      <div role="toolbar" aria-label="Selection actions" className="pstdio-table-selection-toolbar">
        <Button
          data-size="xs"
          data-variant="ghost"
          data-icon="true"
          aria-label="clear-selection"
          onClick={onClearSelection}
        >
          <X size={16} aria-hidden />
        </Button>
        <p>{selectedCount} rows selected</p>
        {selectedCount !== totalCount && (
          <Button data-size="xs" onClick={onSelectAll}>
            Select all {totalCount} rows
          </Button>
        )}
        {actions.length === 1 && actions[0] ? (
          <Button data-size="xs" onClick={() => actions[0]?.onSelect(selectedRows)}>
            {actionLabel}
          </Button>
        ) : null}
        {actions.length > 1 ? (
          <ResourceActionMenu
            actions={actions.map((action) => ({
              key: action.label,
              label: action.label,
              icon: action.icon,
              isDestructive: action.destructive,
              onClick: () => action.onSelect(selectedRows),
            }))}
          >
            <Button data-size="xs">{actionLabel}</Button>
          </ResourceActionMenu>
        ) : null}
      </div>
    </div>
  );
}
