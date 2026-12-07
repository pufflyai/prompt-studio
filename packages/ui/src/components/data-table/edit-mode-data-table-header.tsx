import { Icon, IconButton, Table, Text } from "@chakra-ui/react";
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
    <Table.Header>
      <Table.Row height="10" background="bg.subtle">
        {rowNumbers ? (
          <Table.ColumnHeader
            data-column-id="rowIndex"
            width="fit-content"
            padding={rowDisplayControl ? "2xs" : "xs"}
            background="bg.subtle"
            borderRightWidth="1px"
            borderBottomWidth="1px"
            borderColor="border.subtle"
          >
            {rowDisplayControl}
          </Table.ColumnHeader>
        ) : null}
        {selectionHeader ? (
          <Table.ColumnHeader
            data-column-id="rowSelection"
            padding="xs"
            textAlign="center"
            background="bg.subtle"
            borderRightWidth="1px"
            borderBottomWidth="1px"
            borderColor="border.subtle"
          >
            {selectionHeader}
          </Table.ColumnHeader>
        ) : null}
        {columns.map((column, index) => {
          const isEditing = activeHeader?.columnId === column.id;
          const padding = isEditing ? "0" : "xs";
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
              height="10"
              paddingBlock={padding}
              paddingInlineStart={padding}
              paddingInlineEnd={padding}
              overflow="hidden"
              background="bg.subtle"
              textAlign={column.alignment ?? "left"}
              borderRightWidth="1px"
              borderBottomWidth="1px"
              borderColor="border.subtle"
              cursor={isReadOnly ? "default" : "context-menu"}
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
                  <Text as="div" textStyle="label/S/medium" truncate>
                    {editMode.renderHeader?.(column) ?? column.label}
                  </Text>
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
                  icon: <Icon as={Pencil} boxSize="14px" />,
                  onClick: () => onHeaderEdit(column),
                },
                {
                  key: "delete-column",
                  label: "Delete column",
                  icon: <Icon as={Trash2} boxSize="14px" />,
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
          <Table.ColumnHeader
            data-column-id="editControl"
            width="min-content"
            padding="2xs"
            textAlign="center"
            position="sticky"
            right="0"
            zIndex="3"
            background="bg.subtle"
            borderLeftWidth="1px"
            borderBottomWidth="1px"
            borderColor="border.subtle"
          >
            <IconButton size="xs" variant="ghost" aria-label="Insert column" onClick={onAddColumn}>
              <Plus />
            </IconButton>
          </Table.ColumnHeader>
        ) : null}
      </Table.Row>
    </Table.Header>
  );
};
