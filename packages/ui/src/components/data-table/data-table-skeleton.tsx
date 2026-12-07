import "./data-table.css";

import { Skeleton } from "@pstdio/ui-core/components";

export interface DataTableSkeletonColumn {
  id: string;
  label: string;
}

interface DataTableSkeletonProps {
  /** Real column headers when the caller already knows them. */
  columns?: DataTableSkeletonColumn[];
  /** Placeholder column count when the headers are still unknown. */
  columnCount?: number;
  rowCount?: number;
}

// Deterministic width variation keeps the shimmer organic without re-rendering
// to a different layout on every mount.
const cellWidths = ["70%", "45%", "60%", "35%", "55%"];

export const DataTableSkeleton = (props: DataTableSkeletonProps) => {
  const { columns, columnCount = 3, rowCount = 5 } = props;
  const headers =
    columns && columns.length > 0
      ? columns
      : Array.from({ length: columnCount }, (_, index) => ({ id: `column-${index + 1}`, label: "" }));

  return (
    <table className="data-table full-width pstdio-data-table-placeholder" style={{ width: "100%" }}>
      <thead>
        <tr className="data-table-column-header-row">
          {headers.map((column) => (
            <th key={column.id} scope="col">
              {column.label ? (
                <div className="pstdio-data-table-placeholder-label">{column.label}</div>
              ) : (
                <Skeleton style={{ height: 12, width: "4rem" }} />
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rowCount }, (_, rowIndex) => (
          <tr key={rowIndex}>
            {headers.map((column, columnIndex) => (
              <td key={column.id}>
                <Skeleton style={{ height: 14, width: cellWidths[(rowIndex + columnIndex) % cellWidths.length] }} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
};
