import { type CollectionPageRequest, type ViewFilterGroup, viewDataEvents } from "@pstdio/sdk/extensions";
import { useScopedQueries, useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import {
  type KanbanRendererProps,
  type KanbanRendererViewsSource,
  useKanbanRendererStore,
} from "@pstdio/ui/kanban-renderer";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { presentTicketDetails } from "../data/ticket-presentation";
import { plannerSchemaChanged, plannerTicketsChanged } from "../events";
import { milestonesChanged } from "../milestones/contracts";
import type { ReviewViewProps } from "./review-view";
import { ticketViewsSource } from "./ticket-board-client";
import { type Continuation, nextWindow, restartWindow } from "./ticket-window";
import { usePlannerQuery } from "./use-planner-query";

type Client = ReviewViewProps["client"];
const events = [
  plannerTicketsChanged,
  plannerSchemaChanged,
  milestonesChanged,
  viewDataEvents.sessionsChanged,
  viewDataEvents.workspacesChanged,
  viewDataEvents.resourceAnchorsChanged,
  viewDataEvents.resourcesChanged,
];
type Display = ReturnType<typeof presentTicketDetails>;

function useTicketWindow(
  client: Client,
  storageKey: string,
  initial: KanbanRendererViewsSource["views"][number],
  statusIds: string[],
) {
  const settings = useKanbanRendererStore(storageKey, (s) => s.settings, initial);
  const filter = useKanbanRendererStore(storageKey, (s) => s.filter, initial);
  const sorts = useKanbanRendererStore(storageKey, (s) => s.sorts, initial);
  const [search, searchFor] = useState("");
  const [limit, resize] = useState(50);
  const [collapsedGroups, collapse] = useState<string[]>([]);
  const [viewer] = useState(() => ({
    locale: navigator.language,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    now: new Date().toISOString(),
  }));
  const [continuation, advance] = useState<Continuation>();
  const [display, setDisplay] = useState<{ key: string; data: Display; request: CollectionPageRequest }>();
  const parents = useParentLane(
    client,
    filter,
    sorts,
    statusIds,
    settings.viewMode === "board" && settings.columnGrouping === "status" && settings.swimlanes === "extension",
  );
  const selection = parents.filter;
  const groups = [settings.columnGrouping, settings.rowGrouping].filter((id) => id && id !== "none");
  const fields = useMemo(
    () => [
      ...new Set([
        "title",
        "id",
        ...settings.displayProperties,
        ...(settings.displayProperties.includes("needsAttention") ? ["reviewRequests"] : []),
        ...[settings.columnGrouping, settings.rowGrouping].filter((id) => id && id !== "none"),
      ]),
    ],
    [settings],
  );
  const key = JSON.stringify([selection, sorts, search, limit, collapsedGroups, groups, fields]);
  const position = continuation?.key === key ? continuation : undefined;
  const visible = useWebviewVisibility();
  const { offset = 0, cursor, revision } = position ?? {};
  const request = useMemo<CollectionPageRequest>(
    () => ({
      limit,
      offset,
      fields,
      search,
      searchFields: ["title", ...settings.displayProperties],
      viewer,
      collapsedGroups,
      ...(cursor ? { cursor } : {}),
      ...(revision ? { revision } : {}),
    }),
    [limit, offset, fields, search, settings.displayProperties, viewer, collapsedGroups, cursor, revision],
  );
  const details = (page: CollectionPageRequest) =>
    client.commands["tickets.details"].query(
      {
        page,
        filter: selection,
        sorts,
        groups,
        relationships: fields.includes("workspace"),
        reviews: fields.includes("needsAttention") || fields.includes("reviewRequests"),
      },
      { events },
    );
  // Observe each loaded window. External link changes need not change the ticket revision.
  const earlier = useScopedQueries((position?.previous ?? []).map(details), visible);
  const query = details(request);
  const { value, error: readError, retry: refresh } = usePlannerQuery(client, query);
  const stale = position?.staleRevision;
  useLayoutEffect(() => {
    if (!visible || !stale || query.getSnapshot().data?.page.revision !== stale) return;
    const owner = new AbortController();
    void query.refresh(owner.signal).catch(() => {});
    return () => owner.abort();
  }, [visible, query, stale]);
  const pastError = earlier.find((snapshot) => snapshot.error)?.error;
  const error = readError ?? pastError;
  const retry = () => {
    if (!visible) return;
    if (pastError) {
      for (const previous of position?.previous ?? []) {
        const failed = details(previous);
        if (failed.getSnapshot().error && !failed.isDisposed()) void failed.refresh().catch(() => {});
      }
    }
    if (!pastError || readError) refresh();
  };
  useLayoutEffect(() => {
    if (continuation && !position) {
      advance(undefined);
      return;
    }
    if (
      position &&
      revision &&
      ((error && /revision.*stale|stale.*revision/i.test(error.message)) ||
        (value && value.page.revision !== revision) ||
        earlier.some((part) => part.data && part.data.page.revision !== revision))
    ) {
      advance(restartWindow(position));
      return;
    }
    if (!value || error || (stale && value.page.revision === stale) || earlier.some((part) => !part.data)) return;
    if (position?.restorePages) {
      const next = nextWindow(key, position.previous, request, value.tickets.length, value.page, position.restorePages);
      if (next) {
        advance(next);
        return;
      }
    }
    const data = presentTicketDetails(value);
    if (earlier.length) data.rows = [...earlier.flatMap((part) => presentTicketDetails(part.data!).rows), ...data.rows];
    setDisplay({ key, data, request });
  }, [value, earlier, key, error, position, continuation, request, revision, stale]);
  const data = display?.data;
  const current = display?.key === key && display.request === request;
  const page: NonNullable<KanbanRendererProps["page"]> = {
    request,
    displayed: display?.request,
    result: data?.page,
    loading: !error && (!value || !current),
    onSearchChange: searchFor,
    onCollapsedGroupsChange: collapse,
    onPageSizeChange: resize,
    onPageChange: (index) => advance(index ? { key, offset: index * limit, revision: data?.page.revision } : undefined),
    onLoadMore: () => {
      if (current && data?.page.cursor)
        advance(nextWindow(key, position?.previous, request, data.rows.length - offset, data.page));
    },
  };
  return { data, page, error, retry, parents };
}

function useParentLane(
  client: Client,
  filter: ViewFilterGroup,
  sorts: KanbanRendererViewsSource["views"][number]["sorts"],
  statusIds: string[],
  active: boolean,
) {
  const key = JSON.stringify([filter, sorts, statusIds]);
  const [selection, select] = useState<{ key: string; id: string }>();
  const [next, setNext] = useState<{ key: string; cursor: string; revision: string }>();
  const position = next?.key === key ? next : undefined;
  const query = client.commands["tickets.parents"].query(
    {
      columnKeys: [...statusIds, "No status"],
      filter,
      sorts,
      ...(position ? { cursor: position.cursor, revision: position.revision } : {}),
    },
    { events },
  );
  const { value, error, retry } = usePlannerQuery(client, query, active);
  const id = active && selection?.key === key ? selection.id : undefined;
  useLayoutEffect(() => {
    if (error && next) setNext(undefined);
    if (!active || !value || !id || value.rows.some((row) => row.id === id)) return;
    select(undefined);
  }, [active, value, error, next, id]);
  const rules = active
    ? [
        ...(value?.baseRule ? [value.baseRule] : []),
        ...(id ? [{ attributeId: "parentId", condition: "is" as const, value: id }] : []),
      ]
    : [];
  return {
    active,
    id,
    rows: value?.rows ?? [],
    error,
    retry,
    select: (id?: string) => select(id ? { id, key } : undefined),
    filter: rules.length ? { conjunction: "and" as const, rules, groups: [filter] } : filter,
    first: position ? () => setNext(undefined) : undefined,
    more: value?.nextCursor ? () => setNext({ key, cursor: value.nextCursor!, revision: value.revision }) : undefined,
  };
}

function useScopedWrite(client: Client) {
  const scope = useWebviewScope(client.queries);
  const visible = useWebviewVisibility();
  const pending = useRef(new Set<string>());
  const [error, setError] = useState<Error>();
  const [active, setActive] = useState<AbortController>();
  useLayoutEffect(() => {
    if (!visible || scope !== client.queries.getScope()) return;
    const owner = new AbortController();
    setActive(owner);
    return () => owner.abort();
  }, [visible, scope, client]);
  const assertActive = () => {
    if (!visible || !active || active.signal.aborted || scope !== client.queries.getScope())
      throw new DOMException("This board is no longer active", "AbortError");
  };
  const write = async <T>(key: string, action: () => Promise<T>) => {
    assertActive();
    if (pending.current.has(key)) throw Error("A change is already pending");
    pending.current.add(key);
    setError(undefined);
    try {
      return await action();
    } catch (error) {
      if (!active?.signal.aborted) setError(error instanceof Error ? error : new Error(String(error)));
      throw error;
    } finally {
      pending.current.delete(key);
    }
  };
  return { write, error, setError, assertActive };
}

export const useTicketBoard = (client: Client) => {
  const scope = useWebviewScope(client.queries);
  const controls = useScopedWrite(client);
  const saved = usePlannerQuery(
    client,
    client.commands["tickets.views"].query(undefined, {
      events: [viewDataEvents.boardViewsChanged, plannerSchemaChanged, milestonesChanged],
    }),
  );
  const schema = usePlannerQuery(
    client,
    client.commands["tickets.fields"].query(undefined, { events: [plannerSchemaChanged, milestonesChanged] }),
  );
  const statusIds =
    schema.value?.fields.find((field) => field.id === "status")?.options?.map((option) => option.value) ?? [];
  const viewsSource = saved.value ? ticketViewsSource(client, saved.value, controls.write) : undefined;
  const initial = viewsSource?.views.find((view) => view.id === viewsSource.defaultViewId) ?? viewsSource?.views[0];
  return {
    ...controls,
    initial,
    viewsSource,
    storageKey: JSON.stringify(["tickets", scope]),
    statusIds,
    readError: saved.error ?? schema.error,
    retry: () => {
      saved.retry();
      schema.retry();
    },
  };
};
export { useTicketWindow };
