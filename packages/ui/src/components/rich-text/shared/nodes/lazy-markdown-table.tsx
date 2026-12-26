import { Button } from "@chakra-ui/react";
import { Suspense } from "react";
import type { DataTableProps } from "@/components/data-table/types";
import { AlertMessage } from "@/components/primitives/alert";
import { createRetryableView } from "@/components/primitives/retryable-view";

// Show the original cell text without starting a second editor or duplicating draft state.
const TablePreview = ({ table, pending = false }: { table: DataTableProps; pending?: boolean }) => {
  const columns = table.editMode?.columns ?? [];
  const rows = pending ? table.data.slice(0, table.initialPageSize ?? 30) : table.data;
  return (
    <div aria-busy={pending} style={{ overflowX: "auto" }}>
      <table>
        <thead>
          <tr>
            {columns.map(({ id, label }) => (
              <th key={id}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row.id)}>
              {columns.map(({ id }) => (
                <td key={id}>{String(row[id] ?? "")}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const EditableTable = createRetryableView<DataTableProps>(
  async () => ({ default: (await import("@/components/data-table/edit-mode-data-table")).EditModeDataTable }),
  (table, retry) => (
    <>
      <AlertMessage
        compact
        dismissible={false}
        status="error"
        title="Could not load table controls"
        endElement={<Button onClick={retry}>Try again</Button>}
      />
      <TablePreview table={table} />
    </>
  ),
);

// Keep the Lexical node and its focus target mounted. Only the cell controls can suspend.
export const LazyMarkdownTable = (props: DataTableProps) => (
  <Suspense fallback={<TablePreview table={props} pending />}>
    <EditableTable {...props} />
  </Suspense>
);
