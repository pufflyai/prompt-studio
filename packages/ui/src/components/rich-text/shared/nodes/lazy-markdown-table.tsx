import { lazy, Suspense } from "react";
import type { DataTableProps } from "@/components/data-table/types";
import { AlertMessage } from "@/components/primitives/alert";
import { ErrorBoundary } from "@/components/primitives/error-boundary";
import { ScrollArea } from "@/components/primitives/scroll-area";

// Show the original cell text without starting a second editor or duplicating draft state.
const TablePreview = ({ table, pending = false }: { table: DataTableProps; pending?: boolean }) => {
  const columns = table.editMode?.columns ?? [];
  const pageSize = Math.min(Math.max(table.initialPageSize ?? 30, 1), 50);
  const rows = table.data.slice(0, pageSize);
  return (
    <>
      {!pending && (
        <AlertMessage compact dismissible={false} status="error" title="Could not load table controls">
          {rows.length < table.data.length && `Showing ${rows.length} of ${table.data.length} rows. `}
          Save your work, then reload Prompt Studio to try again.
        </AlertMessage>
      )}
      <ScrollArea aria-busy={pending} showHorizontalScrollbar showVerticalScrollbar={false}>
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
      </ScrollArea>
    </>
  );
};

const EditableTable = lazy(async () => ({
  default: (await import("@/components/data-table/edit-mode-data-table")).EditModeDataTable,
}));

// Keep the Lexical node and its focus target mounted. Only the cell controls can suspend.
export const LazyMarkdownTable = (props: DataTableProps) => (
  <ErrorBoundary fallback={<TablePreview table={props} />}>
    <Suspense fallback={<TablePreview table={props} pending />}>
      <EditableTable {...props} />
    </Suspense>
  </ErrorBoundary>
);
