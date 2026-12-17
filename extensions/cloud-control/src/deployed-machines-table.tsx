import { Button, Flex, HStack, Icon, Text } from "@chakra-ui/react";
import { EmptyState, getIconComponent, SearchableMenu } from "@pstdio/ui";
import { filterRowsByView } from "@pstdio/ui/collection-view-model";
import { DataTable, type DataTableColumnType, type RowData, useDataTableViewStore } from "@pstdio/ui/data-table";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { DeployedMachineRow } from "./deployed-machines-commands";
import { machineStates } from "./machine-labels";
import type { Translate } from "./workspace-monitoring-ui";

interface DeployedMachinesTableProps {
  rows?: DeployedMachineRow[];
  locale: string;
  t: Translate;
  actions?: ReactNode;
  onOpen(row: DeployedMachineRow): void;
  onShutdown(row: DeployedMachineRow): void;
}

const toolbarStorageKey = "pstdio.cloud-control:deployed-machines-v2";
const defaultSettings = { rowNumbers: false };
const columnTypes = {
  workspace: "string",
  template: "string",
  state: "string",
  createdAt: "date",
  reason: "string",
} satisfies Record<string, DataTableColumnType>;
const filterableColumns = ["reason", "template"] as const;

export function DeployedMachinesTable({
  rows: allRows,
  locale,
  t,
  actions,
  onOpen,
  onShutdown,
}: DeployedMachinesTableProps) {
  const [state, setState] = useState("all");
  const rows = state === "all" ? allRows : allRows?.filter((row) => row.state === state);
  const pane = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const element = pane.current;
    if (!element) return;
    // Leave room for the expanded search field, Filter and Display even in a split pane.
    const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 640));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const { filter, setFilter, openRuleIndex, setOpenRuleIndex } = useDataTableViewStore(
    toolbarStorageKey,
    (view) => view,
    { defaultSettings },
  );
  const [stateOpen, setStateOpen] = useState(false);
  // The column menu can start a rule even for fields excluded from Filter.
  // Route its State shortcut to the same single-select as the toolbar.
  useLayoutEffect(() => {
    if (!filter.rules.some((rule) => rule.attributeId === "state")) return;
    if (openRuleIndex !== null && filter.rules[openRuleIndex]?.attributeId === "state") {
      setOpenRuleIndex(null);
      setStateOpen(true);
    }
    setFilter({ ...filter, rules: filter.rules.filter((rule) => rule.attributeId !== "state") });
  }, [filter, openRuleIndex, setFilter, setOpenRuleIndex]);
  const machines = new Map(rows?.map((row) => [row.id, row]));
  const resolveMachine = (row: RowData) => machines.get(String(row.id));
  const headers = {
    workspace: t("cloud-workspaces.workspace", "Workspace"),
    template: t("cloud-workspaces.template", "Template"),
    state: t("cloud-workspaces.state", "State"),
    createdAt: t("cloud-workspaces.created-at", "Created at"),
    reason: t("cloud-workspaces.reason", "Reason"),
  };
  const options = [{ value: "all", label: t("cloud-workspaces.all-states", "All states") }, ...machineStates];
  const controls = (
    <HStack gap="xs" flexWrap="wrap">
      <Text textStyle="label/S/regular">{headers.state}</Text>
      <SearchableMenu
        trigger={
          <Button size="xs" variant="outline">
            {options.find((option) => option.value === state)?.label}
            <Icon as={getIconComponent("chevron-down")} />
          </Button>
        }
        open={stateOpen}
        onOpenChange={({ open }) => setStateOpen(open)}
        showSearch={false}
        searchPlaceholder={headers.state}
        emptyState={null}
        items={options.map(({ value, label }) => ({
          id: value,
          label,
          isSelected: value === state,
          onSelect: () => setState(value),
        }))}
      />
      {actions}
    </HStack>
  );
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
  if (noMatches || (allRows?.length && !rows?.length))
    emptyTitle = t("cloud-workspaces.monitoring-no-workspaces", "No workspaces match these filters.");

  return (
    <Flex ref={pane} direction="column" flex="1" minH="0" minW="0">
      {compact && (
        <HStack justify="end" flexWrap="wrap" flexShrink={0} gap="2xs" p="xs">
          {controls}
        </HStack>
      )}
      <DataTable
        data={data}
        fullWidth
        isReadOnly
        toolbarActions={compact ? undefined : controls}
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
    </Flex>
  );
}
