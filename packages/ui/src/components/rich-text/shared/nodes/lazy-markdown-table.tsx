import { Box } from "@chakra-ui/react";
import { lazy, Suspense } from "react";
import { DataTableSkeleton } from "@/components/data-table/data-table-skeleton";
import type { DataTableProps } from "@/components/data-table/types";
import { AlertMessage } from "@/components/primitives/alert";
import { ErrorBoundary } from "@/components/primitives/error-boundary";
import { ScrollArea } from "@/components/primitives/scroll-area";

// Only expose cell values once their click and keyboard handlers are mounted.
const TableLoading = ({ table }: { table: DataTableProps }) => (
  <Box role="status" aria-label="Loading table" aria-busy="true" overflow="hidden">
    <div aria-hidden="true">
      <DataTableSkeleton columns={table.editMode?.columns} rowCount={Math.min(table.data.length, 5)} />
    </div>
  </Box>
);

const TablePreview = ({ table }: { table: DataTableProps }) => {
  const columns = table.editMode?.columns ?? [];
  const pageSize = Math.min(Math.max(table.initialPageSize ?? 30, 1), 50);
  const rows = table.data.slice(0, pageSize);
  return (
    <>
      <AlertMessage compact dismissible={false} status="error" title="Could not load table controls">
        {rows.length < table.data.length && `Showing ${rows.length} of ${table.data.length} rows. `}
        Save your work, then reload Prompt Studio to try again.
      </AlertMessage>
      <ScrollArea showHorizontalScrollbar showVerticalScrollbar={false}>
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

// The dashboard reports window errors through its redacting client-error handler.
const reportTableError =
  typeof globalThis.reportError === "function" ? (error: Error) => globalThis.reportError(error) : undefined;

// Keep the Lexical node and its focus target mounted. Only the cell controls can suspend.
export const LazyMarkdownTable = (props: DataTableProps) => (
  <ErrorBoundary onError={reportTableError} fallback={<TablePreview table={props} />}>
    <Suspense fallback={<TableLoading table={props} />}>
      <EditableTable {...props} />
    </Suspense>
  </ErrorBoundary>
);
