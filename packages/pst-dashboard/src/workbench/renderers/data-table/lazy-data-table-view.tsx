import { DataTableSkeleton } from "@pstdio/ui/data-table-skeleton";
import { type ComponentProps, Suspense } from "react";
import { createLazyPanel } from "../lazy-panel";
import type { WorkbenchDataTableView as DataTableView } from "./data-table-view";

const DataTable = createLazyPanel(async () => ({
  default: (await import("./data-table-view")).WorkbenchDataTableView,
}));

export const preloadDataTable = DataTable.preload;

export const WorkbenchDataTableView = (props: ComponentProps<typeof DataTableView>) => (
  <Suspense fallback={<DataTableSkeleton />}>
    <DataTable {...props} />
  </Suspense>
);
