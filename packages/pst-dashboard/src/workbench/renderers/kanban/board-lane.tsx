import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { KanbanLanePage } from "@pstdio/sdk/extensions";
import { ScrollArea } from "@pstdio/ui";
import { type KanbanRendererBoardColumn, useSwimlanePaging } from "@pstdio/ui/kanban-renderer";
import { useEffect, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { RegisteredKanbanRendererContribution, WorkbenchCore } from "../../model";
import { rendererQueryKey } from "../renderer-query-key";
import { RendererReadNotice } from "../renderer-read-notice";
import { useRendererRead } from "../use-renderer-read";

export type LaneRow = KanbanLanePage["rows"][number];
type Lane = NonNullable<RegisteredKanbanRendererContribution["lane"]>;

type LaneContext = Pick<import("@pstdio/sdk/extensions").KanbanLaneQuery, "filter" | "sorts">;
interface BoardLaneProps {
  laneScope: string;
  context: LaneContext;
  onResults(rule: LaneRow["rule"] | undefined, columnKeys: string[]): void;
  workbench: WorkbenchCore;
  contribution: RegisteredKanbanRendererContribution;
  ownerKey: string;
  columns: KanbanRendererBoardColumn[];
  eligibleKeys: string[];
  lane: Lane;
  selected?: LaneRow;
  onSelect(row?: LaneRow): void;
  onRefresh(rowId: string, row?: LaneRow): void;
}

interface LaneWindow {
  baseRule?: LaneRow["rule"];
  rows: LaneRow[];
  cursors: string[];
  complete: boolean;
  pages: number;
}

const readLanePages = async (
  lane: Lane,
  columnKeys: string[],
  pages: number,
  signal: AbortSignal,
  previous?: LaneWindow,
  context: LaneContext = {},
): Promise<LaneWindow> => {
  if (!columnKeys.length) return { rows: [], cursors: [], complete: true, pages };
  const rows = new Map(previous?.rows.map((row) => [row.id, row]));
  const cursors = new Set(previous?.cursors);
  let cursor = previous?.cursors.at(-1);
  let baseRule = previous?.baseRule;
  for (let index = previous?.pages ?? 0; index < pages; index++) {
    signal.throwIfAborted();
    const page = await lane.query({ ...context, columnKeys, cursor, limit: 32 }, signal);
    signal.throwIfAborted();
    if (index === 0) baseRule = page.baseRule;
    for (const row of page.rows) rows.set(row.id, row);
    if (!page.nextCursor) return { baseRule, rows: [...rows.values()], cursors: [...cursors], complete: true, pages };
    if (cursors.has(page.nextCursor)) throw new Error("Lane provider repeated a page cursor");
    cursor = page.nextCursor;
    cursors.add(cursor);
  }
  return { baseRule, rows: [...rows.values()], cursors: [...cursors], complete: false, pages };
};

const readLaneWindow = async (
  lane: Lane,
  columnKeys: string[],
  pages: number,
  signal: AbortSignal,
  previous: LaneWindow | undefined,
  context: LaneContext,
) => {
  if (!previous || previous.complete || previous.pages + 1 !== pages)
    return readLanePages(lane, columnKeys, pages, signal, undefined, context);
  try {
    return await readLanePages(lane, columnKeys, pages, signal, previous, context);
  } catch {
    // A provider can invalidate a cursor between pages. Read the current window from its start.
    signal.throwIfAborted();
    return readLanePages(lane, columnKeys, pages, signal, undefined, context);
  }
};

const emptyLane = (result?: LaneWindow) => !result || (!result.rows.length && result.complete);

export const BoardLane = (props: BoardLaneProps) => {
  const { columns, contribution, selected, lane, onSelect, onRefresh, ownerKey, workbench } = props;
  const { t } = useWorkbenchTranslation();
  const { context } = props;
  const keys = props.eligibleKeys;
  const scope = rendererQueryKey([contribution.id, props.laneScope, keys, context]);
  const [pages, setPages] = useState(1);
  const [expanded, setExpanded] = useState<string>();
  const binding = {
    workbench,
    queryEvents: contribution.queryEvents,
    subscribe: contribution.subscribe,
    queryScope: contribution.queryScope,
  };
  const page = useRendererRead<LaneWindow & { revision: string }>({
    ...binding,
    ownerKey: `${ownerKey}:lane`,
    sourceId: contribution.id,
    queryKey: scope,
    refreshKey: String(pages),
    onAccept: (value) =>
      props.onResults(value.baseRule, [...new Set(value.rows.map(({ columnKey }) => columnKey))].sort()),
    load: async (signal, _publish, accepted) => ({
      ...(await readLaneWindow(lane, keys, pages, signal, accepted, context)),
      revision: crypto.randomUUID(),
    }),
  });
  // Reconcile the selection against the same accepted snapshot used by board reads,
  // even while React is still committing the previous page transition.
  const result = page.acceptedValue;
  const current = result?.rows.find((row) => row.id === selected?.id);
  const selectedId = selected?.id;
  const missing = Boolean(selectedId && result && !page.loading && !page.error && !current);
  const absentFromCompleteLane = missing && result?.complete;
  const eligibility = useRendererRead<LaneRow | null>({
    ...binding,
    ownerKey: `${ownerKey}:lane-eligibility`,
    sourceId: contribution.id,
    // A previous window may have reported this ID missing before it was reintroduced.
    queryKey: rendererQueryKey([scope, selectedId, result?.revision]),
    enabled: Boolean(missing && !absentFromCompleteLane),
    load: async (signal) => {
      if (!selectedId) return null;
      const match = await lane.query({ ...context, rowId: selectedId, columnKeys: keys, limit: 1 }, signal);
      return match.rows.find(({ id }) => id === selectedId) ?? null;
    },
  });
  const lookup =
    missing && !absentFromCompleteLane && !eligibility.loading && !eligibility.error ? eligibility.value : undefined;
  useEffect(() => {
    if (!selectedId || page.loading || page.error) return;
    if (current) onRefresh(selectedId, current);
    else if (absentFromCompleteLane) onRefresh(selectedId);
    else if (lookup !== undefined) onRefresh(selectedId, lookup ?? undefined);
  }, [selectedId, page.loading, page.error, current, absentFromCompleteLane, lookup, onRefresh]);
  const detail = useRendererRead({
    ...binding,
    ownerKey: `${ownerKey}:lane-detail`,
    sourceId: contribution.id,
    queryKey: rendererQueryKey([scope, expanded, selected?.id]),
    enabled: Boolean(expanded && lane.disclose),
    load: (signal) => lane.disclose!({ ...context, rowId: expanded!, columnKeys: keys }, signal),
  });
  const nextPage =
    result && !result.complete && !page.error && !page.loading ? () => setPages(result.pages + 1) : undefined;
  const paging = useSwimlanePaging(nextPage);
  if (!selected && !page.error && emptyLane(result)) return null;
  return (
    <ScrollArea
      h="auto"
      maxH="35%"
      flexShrink={0}
      mb="xs"
      viewportProps={{
        ...paging,
        "aria-label": t("boardLane"),
        role: "region",
        tabIndex: result && !result.complete ? 0 : undefined,
      }}
      contentProps={{ display: "flex", flexDirection: "column", gap: "2xs" }}
    >
      {selected && (
        <Button
          size="xs"
          alignSelf="start"
          onClick={() => {
            setExpanded(undefined);
            onSelect();
          }}
          aria-label={t("boardLaneClearFilter", { title: current?.title ?? selected.title })}
        >
          {current?.title ?? selected.title} ×
        </Button>
      )}
      {page.error && <RendererReadNotice error={page.error} retry={() => void page.retry()} />}
      {missing && !absentFromCompleteLane && eligibility.error && (
        <RendererReadNotice error={eligibility.error} retry={() => void eligibility.retry()} />
      )}
      {nextPage && !result?.rows.length && (
        <Button size="xs" alignSelf="start" onClick={nextPage}>
          {t("moreResources")}
        </Button>
      )}
      {result && result.rows.length > 0 && (
        <HStack align="start" gap="xs">
          {columns.map((column) => (
            <Stack
              key={column.id}
              data-testid={`lane-column-${column.id}`}
              minW="260px"
              flex="1 0 260px"
              gap="2xs"
              px="xs"
              bg="bg.subtle"
              colorPalette={column.color ?? "gray"}
              role="group"
              aria-label={column.label}
            >
              {result.rows
                .filter((row) => row.columnKey === column.id)
                .map((row) => (
                  <Box key={row.id}>
                    <HStack gap="2xs">
                      <Button
                        size="xs"
                        minW="0"
                        variant={row.id === selected?.id ? "solid" : "ghost"}
                        aria-pressed={row.id === selected?.id}
                        onClick={() => {
                          setExpanded(undefined);
                          onSelect(row.id === selected?.id ? undefined : row);
                        }}
                      >
                        <Text truncate>{row.title}</Text>
                      </Button>
                      {lane.disclose && (
                        <Button
                          size="xs"
                          variant="ghost"
                          aria-label={t("boardLaneDetails", { title: row.title })}
                          aria-expanded={expanded === row.id}
                          onClick={() => setExpanded(expanded === row.id ? undefined : row.id)}
                        >
                          {expanded === row.id ? "▾" : "▸"}
                        </Button>
                      )}
                    </HStack>
                    {expanded === row.id &&
                      (detail.error ? (
                        <Button onClick={() => void detail.retry()}>{t("boardLaneRetryDetails")}</Button>
                      ) : (
                        detail.value?.fields.map((field) => (
                          <Text key={field.label} textStyle="label/S/medium">
                            {field.label} · {field.value}
                          </Text>
                        ))
                      ))}
                  </Box>
                ))}
            </Stack>
          ))}
        </HStack>
      )}
    </ScrollArea>
  );
};
