import { EmptyState } from "@pstdio/ui";
import { filterRowsByView } from "@pstdio/ui/collection-view-model";
import { DataTable, type DataTableColumnType, type RowData, useDataTableViewStore } from "@pstdio/ui/data-table";
import type { ReactNode } from "react";
import type { DeployedMachineRow } from "./deployed-machines-commands";
import type { Translate } from "./workspace-monitoring-ui";

interface DeployedMachinesTableProps {
  rows?: DeployedMachineRow[];
  locale: string;
  t: Translate;
  actions?: ReactNode;
  onOpen(row: DeployedMachineRow): void;
  onShutdown(row: DeployedMachineRow): void;
}

const toolbarStorageKey = "pstdio.cloud-control:deployed-machines";
const defaultSettings = { rowNumbers: false };
const columnTypes = {
  workspace: "string",
  template: "string",
  state: "string",
  createdAt: "date",
  reason: "string",
} satisfies Record<string, DataTableColumnType>;
const filterableColumns = ["state", "reason", "template"] as const;

export function DeployedMachinesTable({ rows, locale, t, actions, onOpen, onShutdown }: DeployedMachinesTableProps) {
  const filter = useDataTableViewStore(toolbarStorageKey, (view) => view.filter, { defaultSettings });
  const machines = new Map(rows?.map((row) => [row.id, row]));
  const resolveMachine = (row: RowData) => machines.get(String(row.id));
  const headers = {
    workspace: t("cloud-workspaces.workspace", "Workspace"),
    template: t("cloud-workspaces.template", "Template"),
    state: t("cloud-workspaces.state", "State"),
    createdAt: t("cloud-workspaces.created-at", "Created at"),
    reason: t("cloud-workspaces.reason", "Reason"),
  };
  const shutDown = t("cloud-workspaces.shut-down-workspace", "Shut down");
  const formatDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const data = (rows ?? []).map((row) => {
    const date = Date.parse(row.createdAt);
    return {
      id: row.id,
      workspace: row.name,
      template: { display: row.version ? `${row.template}@${row.version}` : row.template, sortValue: row.template },
      state: row.status,
      createdAt: { display: Number.isFinite(date) ? formatDate.format(date) : "—", sortValue: row.createdAt },
      reason: { display: row.reason || "—", sortValue: row.reason },
    };
  });
  // The DataTable applies the rules. Read the same result only to show its filter-only empty state.
  const noMatches =
    rows?.length &&
    (filter.rules.length || filter.groups?.length) &&
    filterRowsByView(
      rows.map((row) => ({
        id: row.id,
        title: row.name,
        attributes: { state: row.status, reason: row.reason, template: row.template },
      })),
      filter,
      filterableColumns.map((id) => ({ id, label: headers[id], type: { kind: "string" } })),
    ).length === 0;
  let emptyTitle: string | undefined;
  if (rows?.length === 0)
    emptyTitle = t("cloud-workspaces.no-deployed-workspaces", "No workspaces on this controller.");
  if (noMatches) emptyTitle = t("cloud-workspaces.monitoring-no-workspaces", "No workspaces match these filters.");

  return (
    <DataTable
      data={data}
      fullWidth
      isReadOnly
      toolbarActions={actions}
      toolbarStorageKey={toolbarStorageKey}
      selectionMode="none"
      hiddenColumns={["id"]}
      filterableColumns={[...filterableColumns]}
      groupableColumns={["state", "template"]}
      // The controller read already loads the list, so it can stay in one scroll area.
      initialPageSize={Number.MAX_SAFE_INTEGER}
      defaultSettings={defaultSettings}
      compactHeaders={headers}
      columnTypes={columnTypes}
      columnRenderers={{ state: { type: "badge" } }}
      getRowId={(row) => String(row.id)}
      onRowClick={(row) => {
        const machine = resolveMachine(row);
        if (machine) onOpen(machine);
      }}
      getRowActions={(row) => {
        const machine = resolveMachine(row);
        return machine?.canStop ? [{ label: shutDown, destructive: true, onSelect: () => onShutdown(machine) }] : [];
      }}
      contentPlaceholder={emptyTitle ? <EmptyState title={emptyTitle} /> : undefined}
    />
  );
}
