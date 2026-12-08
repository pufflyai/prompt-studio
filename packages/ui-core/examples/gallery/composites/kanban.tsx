/** @jsxImportSource @emotion/react */
import { CollectionActionBar } from "@pstdio/ui-core/collection-action-bar";
import {
  Button,
  DisplayChoice,
  DisplaySection,
  emptyFilter,
  FilterChips,
  FilterPicker,
  filterCount,
  IconButton,
  matchesFilter,
} from "@pstdio/ui-core/components";
import { type KanbanPlacement, KanbanRenderer, moveKanbanItem } from "@pstdio/ui-core/kanban-renderer";
import { Columns3, List } from "lucide-react";
import { useState } from "react";
import { row } from "../layout";
import { collectionCriteria, collectionSurface } from "./collection-layout";
import { initialWork, type StageId, stages } from "./kanban-data";
import { workFilterFields, workFilterRecord } from "./work-filters";

const orders = [
  { value: "manual", label: "Manual" },
  { value: "title", label: "Title" },
  { value: "owner", label: "Owner" },
] as const;

const groupingOptions = [
  { value: "status", label: "Status" },
  { value: "none", label: "None" },
] as const;

const subGroupingOptions = [
  { value: "none", label: "None" },
  { value: "priority", label: "Priority" },
] as const;

export const KanbanRendererExample = () => {
  const [view, setView] = useState<"list" | "board">("list");
  const [grouping, setGrouping] = useState<"status" | "none">("status");
  const [subGrouping, setSubGrouping] = useState<"none" | "priority">("none");
  const [work, setWork] = useState(initialWork);
  const [selected, setSelected] = useState("run-eval");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(emptyFilter);
  const [order, setOrder] = useState<(typeof orders)[number]["value"]>("manual");
  const [showPriority, setShowPriority] = useState(true);
  const [showOwner, setShowOwner] = useState(true);
  const [announcement, setAnnouncement] = useState("");
  const query = search.trim().toLowerCase();
  const fields = workFilterFields(work);
  const items = work.filter(
    (entry) =>
      matchesFilter(filter, workFilterRecord(entry)) && `${entry.title} ${entry.owner}`.toLowerCase().includes(query),
  );
  if (order !== "manual") items.sort((first, second) => first[order].localeCompare(second[order]));

  const onMove = (id: string, next: StageId, placement?: KanbanPlacement) => {
    const item = work.find((entry) => entry.id === id);
    if (!item || moveKanbanItem(work, id, next, placement) === work) return;
    setWork((previous) => moveKanbanItem(previous, id, next, placement));
    const label = stages.find((entry) => entry.id === next)?.label;
    setAnnouncement(item.stage === next ? `${item.title} reordered.` : `${item.title} moved to ${label}.`);
  };

  const taskView = {
    items,
    stages,
    selected,
    showPriority,
    showOwner,
    groupByPriority: subGrouping === "priority",
    onSelect: setSelected,
    onMove,
  };
  return (
    <section aria-label="Workflow renderer" css={collectionSurface}>
      <CollectionActionBar
        label="Task actions"
        leading="All work"
        search={{
          label: "Search tasks",
          value: search,
          onChange: setSearch,
          resultLabel: `${items.length} of ${work.length}`,
        }}
        filter={{
          label: "Filter",
          count: filterCount(filter),
          panel: <FilterPicker fields={fields} filter={filter} onChange={setFilter} />,
        }}
        display={{
          label: "Display settings",
          panel: (
            <>
              <DisplaySection title="Display">
                <div
                  css={[
                    row,
                    {
                      backgroundColor: "var(--pstdio-surface-subtle)",
                      borderRadius: "var(--ui-radius)",
                      padding: "var(--ui-spacing)",
                    },
                  ]}
                >
                  <Button
                    className="pstdio-action-quiet"
                    css={[{ flex: 1 }]}
                    aria-pressed={view === "list"}
                    onClick={() => setView("list")}
                  >
                    <List aria-hidden="true" /> List
                  </Button>
                  <Button
                    className="pstdio-action-quiet"
                    css={[{ flex: 1 }]}
                    aria-pressed={view === "board"}
                    onClick={() => setView("board")}
                  >
                    <Columns3 aria-hidden="true" /> Board
                  </Button>
                </div>
                {view === "list" && (
                  <DisplayChoice label="Grouping" value={grouping} options={groupingOptions} onChange={setGrouping} />
                )}
                {(view === "board" || grouping === "status") && (
                  <DisplayChoice
                    label="Sub-grouping"
                    value={subGrouping}
                    options={subGroupingOptions}
                    onChange={setSubGrouping}
                  />
                )}
                <DisplayChoice label="Sort by" value={order} options={orders} onChange={setOrder} />
              </DisplaySection>
              <DisplaySection title="Properties">
                <div css={row}>
                  <Button
                    className="pstdio-action-quiet"
                    aria-pressed={showPriority}
                    onClick={() => setShowPriority(!showPriority)}
                  >
                    Priority
                  </Button>
                  <Button
                    className="pstdio-action-quiet"
                    aria-pressed={showOwner}
                    onClick={() => setShowOwner(!showOwner)}
                  >
                    Owner
                  </Button>
                </div>
              </DisplaySection>
            </>
          ),
        }}
        actions={
          <>
            <IconButton aria-label="List view" aria-pressed={view === "list"} onClick={() => setView("list")}>
              <List aria-hidden="true" />
            </IconButton>
            <IconButton aria-label="Board view" aria-pressed={view === "board"} onClick={() => setView("board")}>
              <Columns3 aria-hidden="true" />
            </IconButton>
          </>
        }
      />
      {filterCount(filter) > 0 && (
        <div css={collectionCriteria}>
          <FilterChips fields={fields} filter={filter} onChange={setFilter} />
        </div>
      )}
      <KanbanRenderer mode={view} grouped={grouping === "status"} manualOrder={order === "manual"} {...taskView} />
      <p role="status" data-slot="visually-hidden">
        {announcement}
      </p>
    </section>
  );
};
