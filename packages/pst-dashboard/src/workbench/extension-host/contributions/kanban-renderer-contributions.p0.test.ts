import { describe, expect, test } from "bun:test";
import type { WorkbenchExtensionKanbanRendererRecord } from "pstdio-api-contracts";
import { viewFilterGroupSchema } from "pstdio-api-contracts";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { registerWorkbenchExtensionKanbanRenderers } from "./kanban-renderer-contributions";

import { queryState } from "./kanban-renderer-query.fixture";

const createDeferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((next) => {
    resolve = next;
  });
  return { promise, resolve };
};

describe("registerWorkbenchExtensionKanbanRenderers", () => {
  test("registers extension-declared default saved views", () => {
    const workbench = createWorkbench();
    const record = {
      id: "tickets",
      extensionId: "pstdio.planner",
      title: "Tickets",
      queryHandlerId: "pstdio-planner.tickets.query",
      defaultViews: [
        {
          id: "all",
          title: "All tickets",
          settings: queryState.settings,
          filter: queryState.filter,
          sorts: [{ attributeId: "updated", direction: "desc" }],
        },
      ],
      defaultActiveViewId: "all",
    } satisfies WorkbenchExtensionKanbanRendererRecord;

    registerWorkbenchExtensionKanbanRenderers({ projectId: "project-1", workbench, executeCommand: async () => [] }, [
      record,
    ]);

    const renderer = getWorkbenchRenderers(workbench).getKanbanRenderer("tickets");

    expect(renderer?.defaultViews).toMatchObject([
      {
        id: "all",
        title: "All tickets",
        settings: queryState.settings,
        filter: queryState.filter,
        sorts: [{ attributeId: "updated", direction: "desc" }],
      },
    ]);
    expect(renderer?.defaultActiveViewId).toBe("all");
  });

  test("sends the current filter, sorts, and display settings to the query", async () => {
    const workbench = createWorkbench();
    const params: unknown[] = [];
    registerWorkbenchExtensionKanbanRenderers(
      {
        projectId: "project-1",
        workbench,
        executeCommand: async (_commandId, request) => {
          params.push(request.params);
          return { rows: [] };
        },
      },
      [{ id: "tickets", extensionId: "pstdio.planner", title: "Tickets", queryHandlerId: "query" }],
    );
    const filter = {
      conjunction: "and" as const,
      rules: [
        { attributeId: "archived", condition: "is-any-of" as const, value: ["active"] },
        { attributeId: "status", condition: "is-none-of" as const, value: ["done"] },
      ],
    };

    await getWorkbenchRenderers(workbench)
      .getKanbanRenderer("tickets")
      ?.executeQuery(
        { ...queryState, filter, sorts: [{ attributeId: "updated", direction: "desc" }] },
        new AbortController().signal,
      );

    expect(params[0]).toMatchObject({
      filter,
      sorts: [{ attributeId: "updated", direction: "desc" }],
      settings: queryState.settings,
    });
  });

  test("maps extension board column action icons into column actions", async () => {
    const workbench = createWorkbench();
    const record = {
      id: "tickets",
      extensionId: "pstdio.planner",
      title: "Tickets",
      queryHandlerId: "pstdio-planner.tickets.query",
    } satisfies WorkbenchExtensionKanbanRendererRecord;

    registerWorkbenchExtensionKanbanRenderers(
      {
        projectId: "project-1",
        workbench,
        executeCommand: async () => ({
          rows: [],
          boardColumnConfigs: {
            todo: {
              actions: [{ id: "archive_all", label: "Archive all", icon: "archive" }],
            },
          },
        }),
      },
      [record],
    );

    const renderer = getWorkbenchRenderers(workbench).getKanbanRenderer("tickets");
    await renderer?.executeQuery(queryState, new AbortController().signal);

    const action = renderer?.getBoardColumnConfig?.("todo").actions?.[0];

    expect(action).toMatchObject({ id: "archive_all", label: "Archive all" });
    expect(action?.icon).toBeDefined();
    expect(typeof action?.icon).not.toBe("string");
  });
});

describe("registerWorkbenchExtensionKanbanRenderers actions", () => {
  test("maps extension row action icons into context menu actions", () => {
    const workbench = createWorkbench();
    const record = {
      id: "tickets",
      extensionId: "pstdio.planner",
      title: "Tickets",
      queryHandlerId: "pstdio-planner.tickets.query",
      rowActions: [
        {
          id: "start-work",
          label: "Implement ticket",
          icon: "play",
          commandId: "pstdio-planner.start-work",
        },
      ],
    } satisfies WorkbenchExtensionKanbanRendererRecord;

    registerWorkbenchExtensionKanbanRenderers({ projectId: "project-1", workbench, executeCommand: async () => [] }, [
      record,
    ]);

    const actions = getWorkbenchRenderers(workbench).getKanbanRenderer("tickets")?.getRowContextMenuActions?.({
      id: "ticket-1",
      title: "Ticket 1",
      attributes: {},
    });

    expect(actions?.[0]).toMatchObject({ key: "start-work", label: "Implement ticket" });
    expect(actions?.[0]?.icon).toBeDefined();
  });

  test("requests params before running row actions with command params", () => {
    const workbench = createWorkbench();
    const calls: Array<{ commandId: string; request: unknown }> = [];
    const record = {
      id: "tickets",
      extensionId: "pstdio.planner",
      title: "Tickets",
      resourceKind: "ticket",
      queryHandlerId: "pstdio-planner.tickets.query",
      rowActions: [
        {
          id: "refine-ticket",
          label: "Refine ticket",
          icon: "sparkles",
          commandId: "pstdio-planner.refine-ticket",
        },
      ],
    } satisfies WorkbenchExtensionKanbanRendererRecord;

    workbench.commands.registerCommand(
      {
        id: "pstdio-planner.refine-ticket",
        label: "Refine ticket",
        params: {
          context: { type: "longtext", label: "Additional context" },
        },
      },
      { execute: () => undefined },
    );
    registerWorkbenchExtensionKanbanRenderers(
      {
        projectId: "project-1",
        workbench,
        executeCommand: async (commandId, request) => {
          calls.push({ commandId, request });
          return { commandId, extensionId: "pstdio.planner", outcome: { ok: true, status: "success" } };
        },
      },
      [record],
    );

    getWorkbenchRenderers(workbench)
      .getKanbanRenderer("tickets")
      ?.getRowContextMenuActions?.({
        id: "ticket-1",
        title: "Ticket 1",
        resource: { type: "ticket", id: "ticket-1", label: "T-1" },
        attributes: {},
      })?.[0]
      ?.onClick();

    const request = workbench.commandPalette.getParamsRequest();

    expect(calls).toEqual([]);
    expect(request?.label).toBe("Refine ticket");
    expect(request?.record.command.id).toBe("workbench.extension.kanbanRenderer.tickets.rowAction.refine-ticket");
    expect(request?.record.command.params).toEqual({
      context: { type: "longtext", label: "Additional context" },
    });
    expect(request?.args).toEqual({ rowId: "ticket-1" });
    expect(request?.context?.resource).toMatchObject({ type: "ticket", id: "ticket-1" });
  });

  test("awaits mutation commands and refreshes after board move mutations", async () => {
    const workbench = createWorkbench();
    const updateDeferred = createDeferred();
    const reorderDeferred = createDeferred();
    const calls: string[] = [];
    const refreshes: string[] = [];
    const record = {
      id: "tickets",
      extensionId: "pstdio.planner",
      title: "Tickets",
      queryHandlerId: "pstdio-planner.tickets.query",
      attributeChangeHandlerId: "pstdio-planner.tickets.onAttributeChange",
      moveHandlerId: "pstdio-planner.tickets.onMove",
    } satisfies WorkbenchExtensionKanbanRendererRecord;

    getWorkbenchRenderers(workbench).onDidRefreshKanbanRenderer((event) => {
      refreshes.push(event.kanbanRendererId);
    });
    registerWorkbenchExtensionKanbanRenderers(
      {
        projectId: "project-1",
        workbench,
        executeCommand: async (commandId) => {
          calls.push(commandId);
          if (commandId === record.attributeChangeHandlerId) await updateDeferred.promise;
          if (commandId === record.moveHandlerId) await reorderDeferred.promise;
          return undefined;
        },
      },
      [record],
      { onAfterMutation: (mutatedRecord) => getWorkbenchRenderers(workbench).refreshKanbanRenderer(mutatedRecord.id) },
    );

    const renderer = getWorkbenchRenderers(workbench).getKanbanRenderer("tickets");
    const attributeChange = renderer?.onAttributeChange?.("ticket-1", "status", "done");

    await Promise.resolve();

    expect(attributeChange).toBeInstanceOf(Promise);
    expect(calls).toEqual([record.attributeChangeHandlerId]);
    expect(refreshes).toEqual([]);

    updateDeferred.resolve();
    await attributeChange;

    expect(refreshes).toEqual(["tickets"]);

    const reorder = renderer?.onMove?.({ rowId: "ticket-1", attributes: {}, order: { beforeRowId: "ticket-2" } });

    await Promise.resolve();

    expect(reorder).toBeInstanceOf(Promise);
    expect(calls).toEqual([record.attributeChangeHandlerId, record.moveHandlerId]);
    expect(refreshes).toEqual(["tickets"]);

    reorderDeferred.resolve();
    await reorder;

    expect(refreshes).toEqual(["tickets", "tickets"]);
  });
});

describe("registerWorkbenchExtensionKanbanRenderers row activation", () => {
  test("runs row activation callbacks and leaves resource rows inert without them", async () => {
    const workbench = createWorkbench();
    const calls: Array<{ commandId: string; resourceType: unknown; rowId: unknown }> = [];
    const record = {
      id: "tickets",
      extensionId: "pstdio.planner",
      title: "Tickets",
      queryHandlerId: "pstdio-planner.tickets.query",
      rowActivationHandlerId: "pstdio-planner.tickets.onRowActivate",
    } satisfies WorkbenchExtensionKanbanRendererRecord;
    const inertRecord = {
      id: "inertTickets",
      extensionId: "pstdio.planner",
      title: "Inert tickets",
      queryHandlerId: "pstdio-planner.inertTickets.query",
    } satisfies WorkbenchExtensionKanbanRendererRecord;

    registerWorkbenchExtensionKanbanRenderers(
      {
        projectId: "project-1",
        workbench,
        executeCommand: async (commandId, request) => {
          const row = request.params?.row as { id?: unknown; resource?: { type?: unknown } } | undefined;
          calls.push({ commandId, resourceType: row?.resource?.type, rowId: row?.id });
          if (commandId === "pstdio-planner.tickets.query") {
            return { rows: [{ id: "ticket-1", title: "Ticket 1", resource: { type: "ticket", id: "ticket-1" } }] };
          }
          return undefined;
        },
      },
      [record, inertRecord],
    );

    const rows = await getWorkbenchRenderers(workbench)
      .getKanbanRenderer("tickets")
      ?.executeQuery(queryState, new AbortController().signal);
    await getWorkbenchRenderers(workbench).getKanbanRenderer("tickets")?.onRowActivate?.(rows![0]!);

    expect(calls.at(-1)).toEqual({
      commandId: "pstdio-planner.tickets.onRowActivate",
      resourceType: "ticket",
      rowId: "ticket-1",
    });
    expect(getWorkbenchRenderers(workbench).getKanbanRenderer("inertTickets")?.onRowActivate).toBeUndefined();
  });
});

test("only the targeted board uses the lane and passes transient selection to its query", async () => {
  const workbench = createWorkbench();
  const calls: unknown[] = [];
  const rule = { attributeId: "parentId", condition: "is" as const, value: "a" };
  const board = { id: "notes.view.board", extensionId: "notes", title: "Notes", queryHandlerId: "cards" };
  const lane = {
    extensionId: "labels",
    viewId: board.id,
    queryHandlerId: "labels.query",
    disclosureHandlerId: "labels.details",
  };
  const registration = registerWorkbenchExtensionKanbanRenderers(
    {
      projectId: "p",
      workbench,
      executeCommand: (id, request) => {
        calls.push(request.params);
        if (id === "labels.query")
          return { rows: [{ id: "a", columnKey: "open", title: "A", rule }], nextCursor: null };
        if (id === "labels.details") return { fields: [] };
        return { rows: [] };
      },
    },
    [
      { ...board, lane },
      { ...board, id: "notes.view.other" },
    ],
  );
  const views = getWorkbenchRenderers(workbench);
  const target = views.getKanbanRenderer(board.id)!;
  const other = views.getKanbanRenderer("notes.view.other")!;
  const signal = new AbortController().signal;
  expect(other.lane).toBeUndefined();
  expect((await target.lane!.query({ columnKeys: ["open"], limit: 1 }, signal)).rows[0]?.id).toBe("a");
  await target.lane!.disclose!({ columnKeys: ["open"], rowId: "a" }, signal);
  const laneSelection = { extensionId: lane.extensionId, rowId: "a", rule };
  await target.executeQuery({ ...queryState, laneSelection }, signal);
  await other.executeQuery({ ...queryState, laneSelection }, signal);
  expect(calls[0]).toMatchObject({ projectId: "p", viewId: board.id, limit: 1 });
  expect(calls[1]).toMatchObject({ projectId: "p", viewId: board.id, rowId: "a" });
  expect(calls[2]).toMatchObject({ laneSelection, filter: { conjunction: "and", rules: [rule] } });
  expect(calls[3]).not.toHaveProperty("laneSelection");
  const priority = { attributeId: "priority", condition: "is" as const, value: "high" };
  const status = { attributeId: "status", condition: "is" as const, value: "open" };
  await target.executeQuery(
    {
      ...queryState,
      laneSelection,
      filter: { conjunction: "or", rules: [status, priority] },
    },
    signal,
  );
  expect(viewFilterGroupSchema.parse((calls[4] as { filter: unknown }).filter)).toEqual({
    conjunction: "and",
    rules: [rule],
    groups: [{ conjunction: "or", rules: [status, priority] }],
  });
  const groups = [{ conjunction: "or" as const, rules: [status, priority] }];
  await target.executeQuery(
    { ...queryState, laneSelection, filter: { conjunction: "and", rules: [], groups } },
    signal,
  );
  expect(viewFilterGroupSchema.parse((calls[5] as { filter: unknown }).filter)).toEqual({
    conjunction: "and",
    rules: [rule],
    groups,
  });
  registration.dispose();
  expect(views.getKanbanRenderer(board.id)).toBeUndefined();
});
