import { Box, Button, HStack, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { KanbanLanePage } from "@pstdio/sdk/extensions";
import { useKanbanRendererStore } from "@pstdio/ui/kanban-renderer";
import { useState } from "react";
import { createWorkbench, getWorkbenchRenderers } from "../../../../model";
import { WorkbenchKanbanView } from "../../../../renderers/kanban/kanban-view";
import { resolveKanbanRendererStorageKey } from "../../../../renderers/kanban/kanban-view-storage";
import { WorkbenchThemeProvider } from "../../../../shell/theme/workbench-theme-provider";
import { frame, variants } from "../../../example-frame";
import * as PagedCollectionsExamples from "../paged-collections.examples";
import * as KanbanMovePreviewExamples from "./kanban-move-preview.examples";
import * as RowTargetNavigationExamples from "./row-target-navigation.examples";

const placement = { instanceId: "sample-lane", panelId: "sample-lane", closable: false };
const storage = resolveKanbanRendererStorageKey("sample-lane", placement);
const titles: KanbanLanePage["rows"] = ["Alpha", "Bravo", "Charlie", "Delta"].map((title, index) => ({
  id: title,
  title,
  columnKey: ["todo", "active", "todo", "No status"][index]!,
  rule: { attributeId: "parent", condition: "is", value: title },
}));
const sample = (disclose: boolean) => {
  const workbench = createWorkbench();
  const renderers = getWorkbenchRenderers(workbench);
  let eligibleTitles = [...titles];
  let revision = 0;
  const listeners = new Set<() => void>();
  const publish = () => {
    for (const listener of listeners) listener();
  };
  let release: (() => void) | undefined;
  renderers.registerKanbanRenderer({
    id: "sample-lane",
    title: "Tickets",
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    attributes: [
      {
        id: "status",
        label: "Status",
        groupable: true,
        type: {
          kind: "enum",
          options: [
            { value: "todo", label: "Todo", color: "gray" },
            { value: "active", label: "In progress", color: "blue" },
            { value: "done", label: "Done", color: "green" },
          ],
        },
      },
      { id: "priority", label: "Priority", filterable: true, type: { kind: "string" } },
      { id: "parent", label: "Parent", type: { kind: "string" } },
      { id: "kind", label: "Kind", type: { kind: "string" } },
    ],
    defaultSettings: {
      viewMode: "board",
      swimlanes: "extension",
      columnGrouping: "status",
      rowGrouping: "none",
      displayProperties: [],
    },
    lane: {
      extensionId: "sample.epics",
      query: async ({ cursor, columnKeys, limit, rowId }) => {
        const eligible = eligibleTitles.filter((row) => columnKeys.includes(row.columnKey));
        if (rowId) return { rows: eligible.filter(({ id }) => id === rowId), nextCursor: null };
        const [cursorRevision, offset] = cursor?.split("/") ?? [];
        if (cursorRevision !== undefined && Number(cursorRevision) !== revision)
          throw new Error("Lane snapshot changed.");
        if (!disclose && !cursor) return { rows: [], nextCursor: `${revision}/0` };
        const start = Number(offset ?? 0);
        const end = start + Math.min(limit, 2);
        return {
          rows: eligible.slice(start, end),
          nextCursor: end < eligible.length ? `${revision}/${end}` : null,
          ...(!cursor && { baseRule: { attributeId: "kind", condition: "is-not" as const, value: "lane" } }),
        };
      },
      disclose: disclose
        ? async ({ rowId }) =>
            eligibleTitles.some(({ id }) => id === rowId)
              ? {
                  fields: [
                    { label: "Shorthand", value: `${rowId.slice(0, 1)}-1` },
                    { label: "Type", value: "Epic" },
                    { label: "Priority", value: "High" },
                    { label: "Linked tickets", value: "1" },
                  ],
                }
              : null
        : undefined,
    },
    executeQuery: async ({ laneSelection }) => {
      if (laneSelection?.rowId === "Alpha")
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      return [
        ...titles
          .filter(({ id }) => id !== "Delta")
          .map((row) => ({
            id: `${row.id}-child`,
            title: `${row.title} child`,
            attributes: {
              parent: row.id,
              status: row.columnKey,
              priority: row.id === "Bravo" ? "high" : "low",
              kind: "card",
            },
          })),
        {
          id: "lane-only",
          title: "Lane-only card",
          attributes: { status: "todo", priority: "low", kind: "lane", parent: "" },
        },
      ];
    },
  });
  return {
    workbench,
    move: () => {
      eligibleTitles = [
        ...eligibleTitles.filter((row) => row.id !== "Bravo"),
        { ...titles[1], columnKey: "done", rule: { attributeId: "parent", condition: "is", value: "Charlie" } },
      ];
      publish();
    },
    restore: () => {
      eligibleTitles = [...titles];
      publish();
    },
    remove: () => {
      eligibleTitles = eligibleTitles.filter((row) => row.id !== "Bravo");
      publish();
    },
    contribution: renderers.getKanbanRenderer("sample-lane")!,
    release: () => release?.(),
    invalidateCursor: () => {
      revision++;
    },
  };
};

const SampleLane = ({ disclose = true }: { disclose?: boolean }) => {
  const [fixture] = useState(() => sample(disclose));
  const [open, setOpen] = useState(true);
  const setFilter = useKanbanRendererStore(storage, (state) => state.setFilter, {
    settings: fixture.contribution.defaultSettings,
  });
  return (
    <WorkbenchThemeProvider>
      <Stack width="480px" height="500px">
        <HStack>
          <Button onClick={fixture.release}>Finish Alpha</Button>
          <Button
            onClick={() =>
              setFilter({ conjunction: "and", rules: [{ attributeId: "priority", condition: "is", value: "high" }] })
            }
          >
            High priority
          </Button>
          <Button onClick={() => setOpen(!open)}>{open ? "Close board" : "Open board"}</Button>
        </HStack>
        <HStack>
          <Button onClick={fixture.move}>Move Bravo</Button>
          {disclose ? (
            <Button onClick={fixture.invalidateCursor}>Invalidate titles</Button>
          ) : (
            <Button onClick={fixture.restore}>Restore Bravo</Button>
          )}
          <Button
            onClick={() =>
              setFilter({
                conjunction: "and",
                rules: [{ attributeId: "status", condition: "is-any-of", value: ["todo"] }],
              })
            }
          >
            Todo only
          </Button>
          <Button onClick={() => setFilter({ conjunction: "and", rules: [] })}>Clear filters</Button>
          <Button onClick={fixture.remove}>Remove Bravo</Button>
        </HStack>
        <Box minH="0" flex="1">
          {open && <WorkbenchKanbanView {...fixture} placement={placement} />}
        </Box>
      </Stack>
    </WorkbenchThemeProvider>
  );
};
const meta = {} satisfies CanvasMeta;
const InlineRowsState: CanvasFrame = { id: "kanban-compact-lane--inline-rows", render: () => <SampleLane /> };

const WithoutDisclosureState: CanvasFrame = {
  id: "kanban-compact-lane--without-disclosure",
  render: () => <SampleLane disclose={false} />,
};

export default { title: "Product/Workbench/Views/Boards and collections" };

export const InlineRows = { name: "Inline rows", ...frame(meta, InlineRowsState) };

export const WithoutDisclosure = { name: "Without disclosure", ...frame(meta, WithoutDisclosureState) };

export const MoveBeforeSave = {
  name: "Move preview",
  ...variants(KanbanMovePreviewExamples.default, {
    "Move before save": KanbanMovePreviewExamples.MoveBeforeSave,
    "Restore after failure": KanbanMovePreviewExamples.RestoreAfterFailure,
    "Property before save": KanbanMovePreviewExamples.PropertyBeforeSave,
    "Property failure": KanbanMovePreviewExamples.PropertyFailure,
    "List property before save": KanbanMovePreviewExamples.ListPropertyBeforeSave,
    "Later property survives failure": KanbanMovePreviewExamples.LaterPropertySurvivesFailure,
  }),
};

export const ImmediatePage = {
  name: "Row target navigation",
  fullscreen: true,
  ...variants(RowTargetNavigationExamples.default, {
    "Immediate page": RowTargetNavigationExamples.ImmediatePage,
    "Badge opens side panel": RowTargetNavigationExamples.BadgeOpensSidePanel,
  }),
};

export const HiddenPageState = {
  name: "Paged collections",
  fullscreen: true,
  ...variants(PagedCollectionsExamples.default, {
    "Hidden page state": PagedCollectionsExamples.HiddenPageState,
    Loading: PagedCollectionsExamples.Loading,
    "Refresh and page boundary": PagedCollectionsExamples.RefreshAndPageBoundary,
    "Empty results": PagedCollectionsExamples.EmptyResults,
    "Filters and sorts": PagedCollectionsExamples.FiltersAndSorts,
    "Rapid navigation": PagedCollectionsExamples.RapidNavigation,
    "Search starts from first page": PagedCollectionsExamples.SearchStartsFromFirstPage,
  }),
};
