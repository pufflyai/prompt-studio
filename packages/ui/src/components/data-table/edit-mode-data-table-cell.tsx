import { type KeyboardEvent, type ReactNode, useRef } from "react";
import { EditModeCellEditor } from "./edit-mode-data-table-editors";
import type { DataTableCellContext, DataTableEditModeColumn, DataTableEditModeConfig } from "./types";

interface EditModeDataTableCellProps {
  activeDraft?: string;
  column: DataTableEditModeColumn;
  context: DataTableCellContext;
  editMode: DataTableEditModeConfig;
  isActive: boolean;
  isReadOnly: boolean;
  wrapRows: boolean;
  onActivate: () => void;
  onCancel: () => void;
  onDraftChange: (draft: string) => void;
  onSave: () => void;
}

export const EditModeDataTableCell = (props: EditModeDataTableCellProps) => {
  const {
    activeDraft = "",
    column,
    context,
    editMode,
    isActive,
    isReadOnly,
    wrapRows,
    onActivate,
    onCancel,
    onDraftChange,
    onSave,
  } = props;
  const cellRef = useRef<HTMLTableCellElement>(null);
  const isEditable = !isReadOnly && (editMode.isCellEditable?.(context) ?? true);
  let content: ReactNode;

  if (isActive) {
    const customEditor = editMode.renderCellEditor?.({ context, value: activeDraft, onChange: onDraftChange });
    content = (
      <EditModeCellEditor
        anchorRef={cellRef}
        draft={activeDraft}
        customEditor={customEditor}
        onChange={onDraftChange}
        onSave={onSave}
        onCancel={onCancel}
      />
    );
  } else {
    content = (
      <div className="pstdio-edit-table-cell-value">
        {editMode.renderCell?.(context) ?? String(context.value ?? "")}
      </div>
    );
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTableCellElement>) => {
    if (!isEditable || isActive || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    onActivate();
  };

  return (
    <td
      ref={cellRef}
      className="pstdio-edit-table-cell"
      data-column-id={column.id}
      data-editable={String(isEditable)}
      data-editing={isActive ? "true" : undefined}
      data-wrap={wrapRows || undefined}
      style={{ textAlign: column.alignment ?? "left" }}
      tabIndex={isEditable && !isActive ? 0 : undefined}
      onClick={isEditable && !isActive ? onActivate : undefined}
      onKeyDown={handleKeyDown}
    >
      {content}
    </td>
  );
};
