/** @jsxImportSource @emotion/react */
import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { DataTable, DataTableEditCell } from "@pstdio/ui-core/data-table";
import { type KanbanItem, type KanbanPage, KanbanRenderer, moveKanbanItem } from "@pstdio/ui-core/kanban-renderer";
import { type ColumnDef, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { useState } from "react";
import { Gallery } from "../gallery-frame";

type Stage = "review" | "ready";
const stages = [
  { id: "review", label: "In review" },
  { id: "ready", label: "Ready" },
] as const;
const fixture = stages.flatMap(({ id, label }) =>
  Array.from(
    { length: 60 },
    (_, index): KanbanItem<Stage> => ({
      id: `${id}-${index}`,
      title: `${label} ${index + 1}`,
      stage: id,
      owner: index % 2 ? "Sam" : "Alex",
    }),
  ),
);
const pageSize = 24;

const Collection = ({ theme }: { theme: CanvasTheme }) => {
  const [items, setItems] = useState<KanbanItem<Stage>[]>(fixture);
  const [limits, setLimits] = useState<Record<Stage, number>>({ review: 0, ready: 0 });
  const [loading, setLoading] = useState<Partial<Record<Stage, boolean>>>({});
  const [selected, setSelected] = useState<string>();
  const visible = stages.flatMap(({ id }) => items.filter((item) => item.stage === id).slice(0, limits[id]));
  const columns: ColumnDef<KanbanItem<Stage>>[] = [
    {
      accessorKey: "title",
      header: "Title",
      cell: ({ row }) => (
        <DataTableEditCell
          label={`Edit ${row.original.title}`}
          value={row.original.title}
          onCommit={(title) =>
            setItems((current) => current.map((item) => (item.id === row.original.id ? { ...item, title } : item)))
          }
        />
      ),
    },
    { accessorKey: "owner", header: "Owner" },
  ];
  const table = useReactTable({ data: visible, columns, getRowId: ({ id }) => id, getCoreRowModel: getCoreRowModel() });
  const stagePage = (stage: Stage): KanbanPage => {
    const count = items.filter((item) => item.stage === stage).length;
    return {
      count,
      cursor: String(limits[stage]),
      loading: loading[stage],
      onLoadMore:
        limits[stage] < count
          ? () => {
              setLoading((current) => ({ ...current, [stage]: true }));
              window.setTimeout(() => {
                setLimits((current) => ({ ...current, [stage]: current[stage] + pageSize }));
                setLoading((current) => ({ ...current, [stage]: false }));
              }, 250);
            }
          : undefined,
    };
  };
  const page = { review: stagePage("review"), ready: stagePage("ready") };
  const next = Object.values(page).find(({ onLoadMore }) => onLoadMore);
  return (
    <Gallery canvasTheme={theme} title="Paged collections">
      <Tabs defaultValue="table">
        <TabsList aria-label="Collection presentation">
          <TabsTab value="table">Table</TabsTab>
          <TabsTab value="board">Board</TabsTab>
          <TabsTab value="list">List</TabsTab>
        </TabsList>
        <TabsPanel value="table">
          <DataTable
            label="Work items"
            table={table}
            onLoadMore={next?.onLoadMore}
            pageCursor={next?.cursor}
            loading={Boolean(loading.ready || loading.review)}
            onRowActivate={({ id }) => setSelected(id)}
            activeRowId={selected}
          />
        </TabsPanel>
        {(["board", "list"] as const).map((mode) => (
          <TabsPanel value={mode} key={mode}>
            <KanbanRenderer
              stages={stages}
              items={visible}
              mode={mode}
              selected={selected}
              onSelect={setSelected}
              stagePages={page}
              showOwner
              onMove={(id, stage, placement) => setItems((current) => moveKanbanItem(current, id, stage, placement))}
            />
          </TabsPanel>
        ))}
      </Tabs>
    </Gallery>
  );
};
export default { title: "Recipes/Paged collections", fullscreen: true } satisfies CanvasMeta;
export const WorkItems = { render: (_args, { theme }) => <Collection theme={theme} /> } satisfies CanvasFrame;
