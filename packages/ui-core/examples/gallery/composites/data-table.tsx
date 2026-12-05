/** @jsxImportSource @emotion/react */
import { CollectionActionBar } from "@pstdio/ui-core/collection-action-bar";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DisplayChoice,
  DisplayColumns,
  DisplaySection,
  DisplaySwitch,
  emptyFilter,
  FilterChips,
  FilterPicker,
  filterCount,
  filterOptions,
  matchesFilter,
  moveColumn,
  TableDisplayPanel,
} from "@pstdio/ui-core/components";
import { DataTable, DataTableEditCell } from "@pstdio/ui-core/data-table";
import {
  type ColumnDef,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { Calendar, CircleDashed, Type, UserRound } from "lucide-react";
import { useState } from "react";
import { collectionCriteria, collectionSurface, type Signal, StatusLabel } from "./collection-layout";

import { type ReleaseRow, releaseRows } from "./data-table-fixture";

const tones: Record<ReleaseRow["status"], Signal> = { Ready: "success", Review: "review", Running: "info" };
const icons = { change: Type, owner: UserRound, status: CircleDashed, due: Calendar };
const columnIds = ["change", "owner", "status", "due"] as const;
const groupingOptions = [
  { value: "none", label: "None" },
  { value: "status", label: "Status", icon: icons.status },
  { value: "owner", label: "Owner", icon: icons.owner },
] as const;

const heights = [
  { value: "compact", label: "Compact" },
  { value: "comfortable", label: "Comfortable" },
  { value: "tall", label: "Tall" },
] as const;
const sortOptions = [
  { value: "none", label: "None" },
  ...columnIds.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1), icon: icons[value] })),
];
const minSize = 84;
const maxSize = 480;
const batchSize = 12;

export const ReleaseDataTable = () => {
  const [data, setData] = useState(releaseRows);
  const [detailsId, setDetailsId] = useState<string>();
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterField, setFilterField] = useState<string>();
  const details = data.find(({ id }) => id === detailsId);
  const markReady = (ids: ReadonlySet<string>) =>
    setData((current) => current.map((entry) => (ids.has(entry.id) ? { ...entry, status: "Ready" } : entry)));
  const columns: ColumnDef<ReleaseRow>[] = [
    {
      accessorKey: "change",
      header: "Change",
      size: 280,
      enableHiding: false,
      enableColumnFilter: false,
      cell: ({
        row: {
          original: { id, change },
        },
      }) => (
        <DataTableEditCell
          label={`Edit ${change}`}
          value={change}
          onCommit={(value) =>
            setData((current) => current.map((entry) => (entry.id === id ? { ...entry, change: value } : entry)))
          }
        />
      ),
    },
    { accessorKey: "owner", header: "Owner", size: 160 },
    {
      accessorKey: "status",
      header: "Status",
      size: 115,
      cell: ({ row }) => <StatusLabel label={row.original.status} tone={tones[row.original.status]} />,
    },
    {
      accessorKey: "due",
      header: "Due",
      size: 115,
      enableResizing: false,
      sortingFn: (left, right) => left.original.dueOrder - right.original.dueOrder,
    },
  ];
  const filters = [
    { id: "status", label: "Status", icon: icons.status, options: filterOptions(data.map(({ status }) => status)) },
    { id: "owner", label: "Owner", icon: icons.owner, options: filterOptions(data.map(({ owner }) => owner)) },
    { id: "due", label: "Due", icon: icons.due, options: filterOptions(data.map(({ due }) => due)) },
  ];
  const [sort, setSort] = useState<SortingState>([]);
  const [criteria, setCriteria] = useState({ search: "", filter: emptyFilter });
  const [rowLimit, setRowLimit] = useState(batchSize);
  const [columnOrder, setColumnOrder] = useState<string[]>([...columnIds]);
  const [grouping, setGrouping] = useState<(typeof groupingOptions)[number]["value"]>("none");
  const [rowHeight, setRowHeight] = useState<(typeof heights)[number]["value"]>("compact");
  const [rowNumbers, setRowNumbers] = useState(false);
  const [wrap, setWrap] = useState(false);
  const { search, filter } = criteria;
  const filtered = Boolean(search.trim()) || filterCount(filter) > 0;
  const table = useReactTable({
    data,
    columns,
    getRowId: (entry) => entry.id,
    state: { sorting: sort, globalFilter: filtered ? criteria : undefined, columnOrder },
    onSortingChange: setSort,
    onColumnOrderChange: setColumnOrder,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getColumnCanGlobalFilter: (column) => column.id === "change",
    globalFilterFn: ({ original }, _id, { search, filter }: typeof criteria) =>
      matchesFilter(filter, { owner: original.owner, status: original.status, due: original.due }) &&
      [original.change, original.owner, original.status, original.due].some((value) =>
        value.toLowerCase().includes(search.trim().toLowerCase()),
      ),
    columnResizeMode: "onChange",
    defaultColumn: { minSize, maxSize },
  });
  const setFilter = (filter: typeof emptyFilter) => {
    table.resetRowSelection(true);
    setRowLimit(batchSize);
    setCriteria((current) => ({ ...current, filter }));
  };
  const setSearch = (search: string) => {
    table.resetRowSelection(true);
    setRowLimit(batchSize);
    setCriteria((current) => ({ ...current, search }));
  };

  const filteredRows = table.getRowModel().rows;
  const filteredCount = filteredRows.length;
  const rows = filteredRows.slice(0, rowLimit);
  const groups = grouping === "none" ? { "": rows } : Object.groupBy(rows, (entry) => entry.original[grouping]);
  return (
    <section css={collectionSurface} aria-label="Release change table">
      <CollectionActionBar
        label="Release change actions"
        leading="Release changes"
        search={{
          label: "Search release changes",
          value: search,
          onChange: setSearch,
          resultLabel: `${filteredCount} of ${data.length}`,
        }}
        filter={{
          label: "Filter",
          count: filterCount(filter),
          open: filterOpen,
          onOpenChange: (open) => {
            setFilterOpen(open);
            if (!open) setFilterField(undefined);
          },
          panel: (
            <FilterPicker
              key={filterField}
              defaultFieldId={filterField}
              fields={filters}
              filter={filter}
              onChange={setFilter}
            />
          ),
        }}
        display={{
          label: "Display settings",
          panel: (
            <TableDisplayPanel
              display={
                <DisplaySection title="Table display">
                  <DisplayChoice label="Grouping" value={grouping} options={groupingOptions} onChange={setGrouping} />
                  <DisplayChoice
                    label="Sort by"
                    value={sort[0]?.id ?? "none"}
                    options={sortOptions}
                    onChange={(value) => setSort(value === "none" ? [] : [{ id: value, desc: false }])}
                  />
                  <DisplaySwitch label="Row numbers" checked={rowNumbers} onChange={setRowNumbers} />
                  <DisplayChoice label="Row height" value={rowHeight} options={heights} onChange={setRowHeight} />
                  <DisplaySwitch label="Wrap rows" checked={wrap} onChange={setWrap} />
                </DisplaySection>
              }
              columns={
                <DisplayColumns
                  columns={table.getAllLeafColumns().map((column) => ({
                    id: column.id,
                    label: String(column.columnDef.header),
                    icon: icons[column.id as keyof typeof icons],
                    visible: column.getIsVisible(),
                    fixed: !column.getCanHide(),
                    onChange: (checked) => column.toggleVisibility(checked),
                  }))}
                  onMove={(from, to, edge) => setColumnOrder((order) => moveColumn(order, from, to, edge))}
                />
              }
            />
          ),
        }}
      />
      {filterCount(filter) > 0 && (
        <div css={collectionCriteria}>
          <FilterChips fields={filters} filter={filter} onChange={setFilter} />
        </div>
      )}
      <DataTable
        table={table}
        label="Release changes"
        columnIcons={icons}
        groups={groups}
        rowHeight={rowHeight}
        rowNumbers={rowNumbers}
        wrap={wrap}
        collapsibleGroups
        selectable
        onLoadMore={rowLimit < filteredCount ? () => setRowLimit((limit) => limit + batchSize) : undefined}
        getRowLabel={({ change }) => change}
        onFilterColumn={(id) => {
          setFilterField(id);
          setFilterOpen(true);
        }}
        onRowActivate={({ id }) => setDetailsId(id)}
        activeRowId={detailsId}
        getRowActions={(row) => [
          { id: "open", label: "Open details", onSelect: () => setDetailsId(row.id) },
          { id: "ready", label: "Mark ready", onSelect: () => markReady(new Set([row.id])) },
        ]}
        selectionActions={[
          {
            id: "ready",
            label: "Mark selected ready",
            onSelect: (rows) => markReady(new Set(rows.map(({ id }) => id))),
          },
        ]}
        emptyMessage="No matching release changes."
      />
      <Dialog
        open={Boolean(details)}
        onOpenChange={(open) => {
          if (!open) setDetailsId(undefined);
        }}
      >
        {details && (
          <DialogContent>
            <DialogTitle>{details.change}</DialogTitle>
            <dl>
              <dt>Owner</dt>
              <dd>{details.owner}</dd>
              <dt>Status</dt>
              <dd>
                <StatusLabel label={details.status} tone={tones[details.status]} />
              </dd>
              <dt>Due</dt>
              <dd>{details.due}</dd>
            </dl>
            <DialogClose render={<Button />}>Close</DialogClose>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
};
