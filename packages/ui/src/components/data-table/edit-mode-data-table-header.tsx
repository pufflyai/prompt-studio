import { Button } from "@ui-sdk/react/button";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import { DataTableManagedColumnHeader } from "./data-table-managed-column-header";
import { EditModeHeaderEditor } from "./edit-mode-data-table-editors";
import { getIcon } from "./helpers";
import type { DataTableEditModeColumn, DataTableEditModeConfig, RowData } from "./types";

interface ActiveHeader {
  columnId: string;
  draft: string;
}

interface EditModeDataTableHeaderProps {
  activeHeader: ActiveHeader | null;
  canMoveColumns: boolean;
  columnIcons?: Record<string, ReactNode>;
  columnWidths: ReadonlyMap<string, number>;
  columns: DataTableEditModeColumn[];
  data: RowData[];
  editMode: DataTableEditModeConfig;
  isReadOnly: boolean;
  rowNumbers: boolean;
  rowDisplayControl?: ReactNode;
  selectionHeader?: ReactNode;
  onAddColumn: () => void;
  onCancelHeaderEdit: () => void;
  onDeleteColumn: (columnId: string) => void;
  onHeaderDraftChange: (draft: string) => void;
  onHeaderEdit: (column: DataTableEditModeColumn) => void;
  onResizeColumn: (columnId: string, width: number | undefined) => void;
  onSaveHeader: () => void;
}

export const EditModeDataTableHeader = (props: EditModeDataTableHeaderProps) => {
  const {
    activeHeader,
    canMoveColumns,
    columnIcons,
    columnWidths,
    columns,
    data,
    editMode,
    isReadOnly,
    rowNumbers,
    rowDisplayControl,
    selectionHeader,
    onAddColumn,
    onCancelHeaderEdit,
    onDeleteColumn,
    onHeaderDraftChange,
    onHeaderEdit,
    onResizeColumn,
    onSaveHeader,
  } = props;

  return (
    <thead>
      <tr className="pstdio-edit-table-head">
        {rowNumbers ? (
          <th
            scope="col"
            data-column-id="rowIndex"
            className="pstdio-data-table-edit-header-cell"
            style={rowDisplayControl ? { padding: "var(--pstdio-space-2xs)" } : undefined}
          >
            {rowDisplayControl}
          </th>
        ) : null}
        {selectionHeader ? (
          <th
            scope="col"
            data-column-id="rowSelection"
            className="pstdio-data-table-edit-header-cell pstdio-edit-table-cell-centered"
          >
            {selectionHeader}
          </th>
        ) : null}
        {columns.map((column, index) => {
          const isEditing = activeHeader?.columnId === column.id;
          const headerIcon = columnIcons?.[column.id] ?? getIcon(data.map((row) => row[column.id]));
          const header = (
            <DataTableManagedColumnHeader
              key={column.id}
              columnId={column.id}
              label={column.label || "untitled"}
              canMove={canMoveColumns}
              columnWidth={columnWidths.get(column.id)}
              onResize={isEditing ? undefined : (width) => onResizeColumn(column.id, width)}
              data-data-column="true"
              scope="col"
              className="pstdio-data-table-edit-header-cell"
              data-editing={isEditing || undefined}
              data-read-only={isReadOnly || undefined}
              style={{ textAlign: column.alignment ?? "left" }}
            >
              {isEditing ? (
                <EditModeHeaderEditor
                  accessibleName={column.label || "empty"}
                  draft={activeHeader.draft}
                  onChange={onHeaderDraftChange}
                  onSave={onSaveHeader}
                  onCancel={onCancelHeaderEdit}
                />
              ) : (
                <div
                  className="pstdio-flex"
                  style={{ alignItems: "center", gap: "calc(var(--ui-spacing) * 1)", minWidth: 0, overflow: "hidden" }}
                >
                  {headerIcon}
                  <div className="pstdio-data-table-header-label">
                    {editMode.renderHeader?.(column) ?? column.label}
                  </div>
                  {!rowNumbers && index === 0 ? rowDisplayControl : null}
                </div>
              )}
            </DataTableManagedColumnHeader>
          );

          if (isReadOnly) return header;

          return (
            <ResourceContextMenu
              key={column.id}
              contentMinWidth="12rem"
              actions={[
                {
                  key: "edit-header",
                  label: "Rename column",
                  icon: <Pencil size={14} aria-hidden />,
                  onClick: () => onHeaderEdit(column),
                },
                {
                  key: "delete-column",
                  label: "Delete column",
                  icon: <Trash2 size={14} aria-hidden />,
                  isDisabled: columns.length === 1,
                  separatorBefore: true,
                  onClick: () => onDeleteColumn(column.id),
                },
              ]}
            >
              {header}
            </ResourceContextMenu>
          );
        })}
        {!isReadOnly ? (
          <th
            scope="col"
            data-column-id="editControl"
            className="pstdio-data-table-edit-header-cell pstdio-edit-table-controls pstdio-edit-table-cell-centered"
          >
            <Button
              data-size="xs"
              data-variant="ghost"
              data-icon="true"
              aria-label="Insert column"
              onClick={onAddColumn}
            >
              <Plus size={14} aria-hidden />
            </Button>
          </th>
        ) : null}
      </tr>
    </thead>
  );
};
