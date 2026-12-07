import { ChevronDown, ChevronRight } from "lucide-react";

export interface DataTableGroupRowProps {
  label: string;
  count: number;
  collapsed: boolean;
  columnCount: number;
  onToggle: () => void;
}

/** One row per group value. Collapsing it is screen state and is never saved. */
export const DataTableGroupRow = (props: DataTableGroupRowProps) => {
  const { label, count, collapsed, columnCount, onToggle } = props;
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <tr data-testid="data-table-group-row" className="pstdio-data-table-group-row">
      <td colSpan={columnCount}>
        <button type="button" aria-expanded={!collapsed} onClick={onToggle}>
          <Chevron size={14} aria-hidden />
          <span>{label}</span>
          <span className="pstdio-data-table-group-count">{count}</span>
        </button>
      </td>
    </tr>
  );
};
