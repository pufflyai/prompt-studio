import { expect, test } from "bun:test";
import type { WorkbenchExtensionKanbanRendererRecord } from "pstdio-api-contracts";
import { createWorkbench, getWorkbenchRenderers, type KanbanRendererQueryState } from "../../model";
import { registerWorkbenchExtensionKanbanRenderers } from "./kanban-renderer-contributions";

const createDeferred = <TValue>() => {
  let resolve!: (value: TValue) => void;
  const promise = new Promise<TValue>((next) => {
    resolve = next;
  });
  return { promise, resolve };
};

const queryState: KanbanRendererQueryState = {
  settings: {
    viewMode: "board",
    columnGrouping: "workflow",
    rowGrouping: "none",
    displayProperties: [],
  },
  filter: { conjunction: "and", rules: [] },
  sorts: [],
};

test("keeps rows and query metadata from the latest overlapping request", async () => {
  const workbench = createWorkbench();
  const record = {
    id: "recipes",
    extensionId: "example.recipes",
    title: "Recipes",
    queryHandlerId: "recipes.query",
    attributes: [],
  } satisfies WorkbenchExtensionKanbanRendererRecord;
  const workflow = createDeferred<unknown>();
  const review = createDeferred<unknown>();
  registerWorkbenchExtensionKanbanRenderers(
    {
      projectId: "project-1",
      workbench,
      executeCommand: async (_commandId, input) => {
        const settings = input.params?.settings as KanbanRendererQueryState["settings"] | undefined;
        if (!settings) throw new Error("Expected query settings");
        return settings.columnGrouping === "review" ? review.promise : workflow.promise;
      },
    },
    [record],
  );

  const renderer = getWorkbenchRenderers(workbench).getKanbanRenderer("recipes")!;
  const workflowQuery = renderer.executeQuery(queryState, new AbortController().signal);
  const reviewQuery = renderer.executeQuery(
    {
      ...queryState,
      settings: { ...queryState.settings, columnGrouping: "review" },
    },
    new AbortController().signal,
  );
  review.resolve({
    rows: [{ id: "latest", title: "Latest", attributes: {} }],
    attributes: [
      {
        id: "review",
        label: "Review",
        type: { kind: "enum", options: [{ value: "todo", label: "Todo", color: "purple" }] },
      },
    ],
    boardColumnConfigs: { todo: { color: "purple" }, "review-only": { canCreate: true } },
  });
  expect(await reviewQuery).toMatchObject([{ id: "latest" }]);

  workflow.resolve({
    rows: [{ id: "stale", title: "Stale", attributes: {} }],
    attributes: [
      {
        id: "workflow",
        label: "Workflow",
        type: { kind: "enum", options: [{ value: "todo", label: "Todo", color: "blue" }] },
      },
    ],
    boardColumnConfigs: { "workflow-only": { canCreate: true } },
  });
  await workflowQuery;

  if (!("getSnapshot" in renderer.attributes)) throw new Error("Expected live attributes");
  expect(renderer.attributes.getSnapshot()).toMatchObject([{ id: "review", type: { kind: "enum" } }]);
  expect(renderer.getBoardColumnConfig?.("todo").color).toBe("purple");
  expect(renderer.getBoardColumnConfig?.("review-only").canCreate).toBe(true);
  expect(renderer.getBoardColumnConfig?.("workflow-only").canCreate).toBeUndefined();
});

test("refreshes query-owned enum choices and column rules without a status provider", async () => {
  const workbench = createWorkbench();
  let options = [{ value: "todo", label: "Todo", color: "blue", icon: "Circle" }];
  const record = {
    id: "categories",
    extensionId: "example.categories",
    title: "Categories",
    queryHandlerId: "categories.query",
    attributes: [],
  } satisfies WorkbenchExtensionKanbanRendererRecord;
  registerWorkbenchExtensionKanbanRenderers(
    {
      projectId: "project-1",
      workbench,
      executeCommand: async () => ({
        rows: [{ id: "task", title: "Task", attributes: { workflow: "todo" } }],
        attributes: [
          { id: "workflow", label: "Workflow", type: { kind: "enum", options }, filterable: true, groupable: true },
        ],
        boardColumnConfigs: {
          todo: {
            color: options[0]!.color,
            canCreate: true,
            actions: [{ id: "archive", label: "Archive" }],
          },
        },
      }),
    },
    [record],
  );
  const renderer = getWorkbenchRenderers(workbench).getKanbanRenderer("categories")!;
  if (!("getSnapshot" in renderer.attributes)) throw new Error("Expected live attributes");
  let notifications = 0;
  const dispose = renderer.attributes.subscribe(() => {
    notifications += 1;
  });
  await renderer.executeQuery(queryState, new AbortController().signal);
  expect(renderer.attributes.getSnapshot()).toMatchObject([{ type: { kind: "enum", options } }]);
  options = [{ value: "todo", label: "Ready", color: "purple", icon: "Check" }];
  await renderer.executeQuery(queryState, new AbortController().signal);
  expect(renderer.attributes.getSnapshot()).toMatchObject([{ type: { kind: "enum", options } }]);
  expect(notifications).toBe(2);
  expect(renderer.getBoardColumnConfig?.("todo")).toMatchObject({
    color: "purple",
    canCreate: true,
    actions: [{ id: "archive", label: "Archive" }],
  });
  dispose();
});

test("group notes dispatch local public command refs in their owning extension", async () => {
  const workbench = createWorkbench();
  workbench.pageLocations.setProject("project");
  let opened = false;
  workbench.commands.registerCommand(
    { id: "example.devices.command.details", label: "Device details" },
    {
      execute: () => {
        opened = true;
      },
    },
  );
  const record = {
    id: "devices",
    extensionId: "example.devices",
    title: "Devices",
    queryHandlerId: "query",
    attributes: [],
  } satisfies WorkbenchExtensionKanbanRendererRecord;
  registerWorkbenchExtensionKanbanRenderers(
    {
      projectId: "project",
      workbench,
      executeCommand: async () => ({
        rows: [],
        attributes: [
          {
            id: "device",
            label: "Device",
            type: {
              kind: "enum",
              options: [
                {
                  value: "local",
                  label: "This device",
                  note: "2 / 6",
                  noteAction: { kind: "command", target: { command: { kind: "command", id: "details" } } },
                  contextMenuActions: [
                    {
                      id: "details",
                      label: "This device",
                      action: { kind: "command", target: { command: { kind: "command", id: "details" } } },
                    },
                  ],
                },
              ],
            },
          },
        ],
      }),
    },
    [record],
  );
  const renderer = getWorkbenchRenderers(workbench).getKanbanRenderer("devices")!;
  await renderer.executeQuery(queryState, new AbortController().signal);
  if (!("getSnapshot" in renderer.attributes)) throw new Error("Expected live attributes");
  const type = renderer.attributes.getSnapshot()[0]!.type;
  if (type.kind !== "enum" || !Array.isArray(type.options)) throw new Error("Expected enum");
  type.options[0]!.onNoteClick?.();
  await Promise.resolve();
  expect(opened).toBe(true);
  opened = false;
  expect(type.options[0]!.contextMenuActions?.[0]?.label).toBe("This device");
  type.options[0]!.contextMenuActions?.[0]?.onAction();
  await Promise.resolve();
  expect(opened).toBe(true);
  opened = false;
  workbench.pageLocations.setProject("another-project");
  type.options[0]!.contextMenuActions?.[0]?.onAction();
  await Promise.resolve();
  expect(opened).toBe(false);
});

test("nested child rows keep their resources and navigation targets at every depth", async () => {
  const workbench = createWorkbench();
  const record = {
    id: "rules",
    extensionId: "example.rules",
    title: "Rules",
    queryHandlerId: "rules.query",
    attributes: [],
  } satisfies WorkbenchExtensionKanbanRendererRecord;
  registerWorkbenchExtensionKanbanRenderers(
    {
      projectId: "project-1",
      workbench,
      executeCommand: async () => ({
        rows: [
          {
            id: "rule",
            title: "Rule",
            attributes: {},
            children: [
              {
                id: "check",
                title: "Check",
                attributes: {},
                children: [
                  {
                    id: "example",
                    title: "Example",
                    attributes: {},
                    target: { kind: "page", page: { kind: "page", id: "example" } },
                  },
                ],
              },
            ],
          },
        ],
      }),
    },
    [record],
  );
  const renderer = getWorkbenchRenderers(workbench).getKanbanRenderer("rules")!;
  const [rule] = await renderer.executeQuery(queryState, new AbortController().signal);
  const example = rule.children?.[0]?.children?.[0];
  expect(example?.id).toBe("example");
  expect(example?.target).toMatchObject({ kind: "page", page: { extensionId: "example.rules", id: "example" } });
});
test("an aborted lane selection cannot publish metadata after the provider finishes", async () => {
  const workbench = createWorkbench();
  const deferred = createDeferred<unknown>();
  const record = {
    id: "tickets",
    extensionId: "sample.tickets",
    title: "Tickets",
    queryHandlerId: "tickets.query",
    attributes: [],
    lane: { extensionId: "sample.epics", viewId: "tickets", queryHandlerId: "lane.query" },
  } satisfies WorkbenchExtensionKanbanRendererRecord;
  registerWorkbenchExtensionKanbanRenderers(
    { projectId: "project-1", workbench, executeCommand: async () => deferred.promise },
    [record],
  );
  const renderer = getWorkbenchRenderers(workbench).getKanbanRenderer("tickets")!;
  const controller = new AbortController();
  const read = renderer.executeQuery(
    {
      ...queryState,
      laneSelection: {
        rowId: "Alpha",
        extensionId: "sample.epics",
        rule: { attributeId: "parent", condition: "is", value: "Alpha" },
      },
    },
    controller.signal,
  );
  controller.abort();
  deferred.resolve({ rows: [], boardColumnConfigs: { obsolete: { canCreate: true } } });
  await expect(read).rejects.toThrow();
  expect(renderer.getBoardColumnConfig?.("obsolete").canCreate).toBeUndefined();
  await workbench.dispose();
});
