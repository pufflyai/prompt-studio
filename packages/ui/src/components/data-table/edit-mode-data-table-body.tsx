import { Button } from "@ui-sdk/react/button";
import { Plus, Trash2 } from "lucide-react";
import { ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import { EditModeDataTableCell } from "./edit-mode-data-table-cell";
import { EditModeSelectionCell } from "./edit-mode-data-table-selection";
import type { DataTableCellContext, DataTableEditModeColumn, DataTableEditModeConfig, RowData } from "./types";

interface ActiveCell {
  rowId: string;
  columnId: string;
  draft: string;
}

interface EditModeDataTableBodyProps {
  activeCell: ActiveCell | null;
  columns: DataTableEditModeColumn[];
  data: RowData[];
  editMode: DataTableEditModeConfig;
  enableSelection: boolean;
  isReadOnly: boolean;
  pageIndex: number;
  pageRows: RowData[];
  pageSize: number;
  rowNumbers: boolean;
  selectedRowIds: Set<string>;
  showNewRow: boolean;
  wrapRows: boolean;
  onActivateCell: (cell: ActiveCell) => void;
  onAddRow: () => void;
  onCancelCell: () => void;
  onCommitCell: () => void;
  onDraftChange: (cell: ActiveCell) => void;
  onRemoveRow: (rowId: string) => void;
  onToggleRowSelection: (rowId: string, checked: boolean) => void;
  rowIdFor: (row: RowData, index: number) => string;
}

export const EditModeDataTableBody = (props: EditModeDataTableBodyProps) => {
  const {
    activeCell,
    columns,
    data,
    editMode,
    enableSelection,
    isReadOnly,
    pageIndex,
    pageRows,
    pageSize,
    rowNumbers,
    selectedRowIds,
    showNewRow,
    wrapRows,
    onActivateCell,
    onAddRow,
    onCancelCell,
    onCommitCell,
    onDraftChange,
    onRemoveRow,
    onToggleRowSelection,
    rowIdFor,
  } = props;

  return (
    <tbody>
      {pageRows.map((row, visibleIndex) => {
        const rowIndex = pageIndex * pageSize + visibleIndex;
        const sourceIndex = data.indexOf(row);
        const rowId = rowIdFor(row, sourceIndex);
        const tableRow = (
          <tr
            key={rowId}
            data-document-row="true"
            data-selected={selectedRowIds.has(rowId) ? "true" : undefined}
            aria-selected={selectedRowIds.has(rowId)}
            className="pstdio-edit-table-row"
            data-wrap={wrapRows || undefined}
          >
            {rowNumbers ? (
              <td data-column-id="rowIndex" className="pstdio-edit-table-cell pstdio-edit-table-row-index">
                {rowIndex + 1}
              </td>
            ) : null}
            {enableSelection ? (
              <EditModeSelectionCell
                checked={selectedRowIds.has(rowId)}
                onChange={(checked) => onToggleRowSelection(rowId, checked)}
              />
            ) : null}
            {columns.map((column) => {
              const context: DataTableCellContext = {
                row,
                rowId,
                columnId: column.id,
                value: row[column.id] ?? "",
              };
              const isActive = activeCell?.rowId === rowId && activeCell.columnId === column.id;
              return (
                <EditModeDataTableCell
                  key={column.id}
                  activeDraft={isActive ? activeCell?.draft : undefined}
                  column={column}
                  context={context}
                  editMode={editMode}
                  isActive={isActive}
                  isReadOnly={isReadOnly}
                  wrapRows={wrapRows}
                  onActivate={() => onActivateCell({ rowId, columnId: column.id, draft: String(context.value ?? "") })}
                  onDraftChange={(draft) => onDraftChange({ rowId, columnId: column.id, draft })}
                  onSave={onCommitCell}
                  onCancel={onCancelCell}
                />
              );
            })}
            {!isReadOnly ? (
              <td data-column-id="editControl" className="pstdio-edit-table-cell pstdio-edit-table-controls" />
            ) : null}
          </tr>
        );

        if (isReadOnly) return tableRow;

        return (
          <ResourceContextMenu
            key={rowId}
            contentMinWidth="12rem"
            actions={[
              {
                key: "delete-row",
                label: "Delete row",
                icon: <Trash2 size={14} aria-hidden />,
                onClick: () => onRemoveRow(rowId),
              },
            ]}
          >
            {tableRow}
          </ResourceContextMenu>
        );
      })}
      {!isReadOnly && showNewRow ? (
        <tr>
          <td colSpan={columns.length + 1 + (rowNumbers ? 1 : 0) + (enableSelection ? 1 : 0)}>
            <Button data-size="xs" data-variant="ghost" className="pstdio-edit-table-new-row" onClick={onAddRow}>
              <Plus size={14} aria-hidden />
              New row
            </Button>
          </td>
        </tr>
      ) : null}
    </tbody>
  );
};
