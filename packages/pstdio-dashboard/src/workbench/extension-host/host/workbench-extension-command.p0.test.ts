import { describe, expect, test } from "bun:test";
import { PstdioConnectionError } from "@pstdio/sdk/client";
import { CommandOutcomeError, createScopedQueryClient } from "@pstdio/sdk/extensions";
import { createWorkbench } from "../../model";
import {
  createResourceViewerFixture,
  viewerPage,
  viewerPanel,
  viewerResource,
} from "../../model/controllers/resource-viewers/resource-viewer-test-fixture";
import { getWorkbenchOperations } from "../../model/registries/mutations/operations";
import { runWorkbenchCommandOperation } from "./workbench-command-operation";
import {
  executeWorkbenchExtensionCommand,
  executeWorkbenchExtensionCommandResponse,
} from "./workbench-extension-command";

test("an owner confirms the captured workbench command inputs before they are dispatched", async () => {
  const { w } = createResourceViewerFixture();
  const params = { destination: "selected destination" };
  const sent: unknown[] = [];
  const command = {
    id: "write",
    extensionId: "example",
    title: "Approve destination",
    requiresOwnerConfirmation: true as const,
  };
  const request = executeWorkbenchExtensionCommandResponse(
    {
      projectId: "project",
      workbench: w,
      metadata: { commands: [command] },
      executeCommand(_id, body) {
        sent.push(body);
        return { outcome: { ok: true, status: "success" } };
      },
    },
    command.id,
    { params },
  );
  const dialog = w.commandPalette.store.getState().confirmation;
  expect(dialog?.description).toContain(params.destination);
  expect(sent).toHaveLength(0);
  params.destination = "changed destination";
  dialog?.resolve(true);
  await request;
  expect(sent).toMatchObject([{ ownerConfirmed: true, params: { destination: "selected destination" } }]);
});

test.each([
  "run-attempt",
  "start-work",
])("a refused Planner %s closes the dialog and keeps safe retry details", async (commandName) => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", accountId: "original", extensionId: "pstdio" });
  const operations = getWorkbenchOperations(queries);
  const id = `pstdio.planner.command.${commandName}`;
  let admitted = false;
  try {
    const result = runWorkbenchCommandOperation({
      operations,
      projectId: "project",
      command: { id, extensionId: "pstdio.planner", title: "Implement ticket", mutating: true },
      params: {
        ticket: "PS-1",
        workspace: { providerId: "pstdio.worktree", params: { base: "feature/base", token: "drop" } },
      },
      onAdmitted: () => {
        admitted = true;
      },
      write: async () => {
        throw new CommandOutcomeError(
          commandName === "run-attempt"
            ? {
                ok: false,
                status: "error",
                reason: "Harness unavailable",
                error: { name: "AttemptLaunchRefused", message: "Harness unavailable" },
              }
            : { ok: false, status: "rejected", reason: "Harness unavailable" },
        );
      },
    });
    await expect(result).rejects.toThrow("Harness unavailable");
    expect(admitted).toBe(true);
    const [recovery] = operations.getSnapshot().recovery;
    expect(recovery?.status).toBe("rejected");
    expect(recovery?.draft).toEqual({
      commandId: id,
      ticket: "PS-1",
      workspace: { providerId: "pstdio.worktree", params: { base: "feature/base" } },
    });
  } finally {
    queries.dispose();
  }
});

test.each([
  "ticket",
  "gate",
])("a lost Timeline %s create preserves its authored input and blocks a duplicate write", async (kind) => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", accountId: "original", extensionId: "pstdio" });
  const operations = getWorkbenchOperations(queries);
  const id = `pstdio.planner.command.timeline.${kind}.create`;
  let writes = 0;
  const submit = () =>
    runWorkbenchCommandOperation({
      operations,
      projectId: "project",
      command: { id, extensionId: "pstdio.planner", title: "Create Timeline item", mutating: true },
      params: {
        content: "# Keep this authored draft",
        deadline: "next",
        attributes: { status: "backlog", tags: ["review"] },
        attachments: [
          { id: "file", name: "evidence.txt", hash: "head", mimeType: null, url: "https://example.invalid/private" },
        ],
      },
      write: async () => {
        writes++;
        throw new PstdioConnectionError(new Error("Reply lost"));
      },
    });
  try {
    await expect(submit()).rejects.toThrow("Could not connect");
    const [entry] = operations.getSnapshot().recovery;
    expect(entry?.draft).toEqual({
      commandId: id,
      content: "# Keep this authored draft",
      deadline: "next",
      attributes: { status: "backlog", tags: ["review"] },
      attachments: [{ id: "file", name: "evidence.txt", hash: "head", mimeType: null }],
    });
    expect(entry?.canCheck).toBe(false);
    expect(submit).toThrow("This action is still pending");
    queries.setAuthority({ accountId: "other" });
    expect(operations.getSnapshot().recovery).toEqual([]);
    queries.setAuthority({ accountId: "original" });
    expect(operations.getSnapshot().recovery[0]?.id).toBe(entry!.id);
    expect(writes).toBe(1);
  } finally {
    queries.dispose();
  }
});

for (const type of ["record", "draft"])
  test(`creating a ${type} after the Main page moved opens the destination page`, async () => {
    const { w } = createResourceViewerFixture({ homePage: true });
    w.movePanel(w.pages.getContent()!.widgetId, "side");
    expect(w.pages.store.getState().activePageId).toBeUndefined();
    await executeWorkbenchExtensionCommandResponse(
      {
        projectId: "project",
        workbench: w,
        executeCommand: () => ({
          outcome: {
            ok: true,
            status: "success",
            navigationRequests: [
              {
                kind: "page",
                page: viewerPage("reader"),
                resource: viewerResource("created", type),
              },
            ],
          },
        }),
      },
      "create",
    );
    expect(w.pages.store.getState().activePageId).toBe("reader");
    expect(w.pages.getContent()?.resource).toMatchObject({ id: "created", type });
  });

for (const [region, source] of [
  ["main", undefined],
  ["main", "panel-add"],
  ["side", "panel-add"],
  ["secondary", "panel-add"],
] as const)
  test(`a resource creation result uses the declared page or an explicit Add destination (${region}, ${source})`, async () => {
    const { w } = createResourceViewerFixture();
    const location = w.pages.store.getState().location;
    await executeWorkbenchExtensionCommandResponse(
      {
        projectId: "project",
        workbench: w,
        executeCommand: () => ({
          outcome: {
            ok: true,
            status: "success",
            navigationRequests: [
              {
                kind: "page",
                page: viewerPage("reader"),
                resource: viewerResource("created"),
              },
            ],
          },
        }),
      },
      "create",
      { region, source },
    );
    if (source === "panel-add") {
      expect(w.pages.store.getState().location).toEqual(location);
      expect(w.layout.getActivePanel(region)?.resource?.id).toBe("created");
    } else {
      expect(w.pages.store.getState().activePageId).toBe("reader");
      expect(w.pages.getContent()?.resource?.id).toBe("created");
    }
  });

test.each([false, true])("a Main Add continues after its own result changes the tray (nested=%s)", async (nested) => {
  const { w, openMain } = createResourceViewerFixture({ tabs: true, homePage: true });
  const page = (id: string) => ({
    kind: "page" as const,
    page: viewerPage("reader"),
    resource: viewerResource(id),
    open: "pin" as const,
  });
  const executeCommand = (id: string) => ({
    outcome: {
      ok: true,
      status: "success",
      navigationRequests:
        id === "create-first"
          ? [page("first")]
          : [
              nested
                ? { kind: "command", target: { command: { kind: "command", id: "create-first" } } }
                : page("first"),
              page("second"),
            ],
    },
  });
  const context = { projectId: "project", workbench: w, executeCommand };
  w.commands.registerCommand(
    { id: "create-first", label: "Create first" },
    { execute: (_args, invocation) => executeWorkbenchExtensionCommand(context, "create-first", invocation) },
  );
  await openMain("original");
  await executeWorkbenchExtensionCommandResponse(context, "create", { region: "main", source: "panel-add" });
  expect(w.pages.store.getState().location?.resource?.id).toBe("second");
});

test.each([
  false,
  true,
])("a Main Add preserves the next page's layout across tray owners (compound=%s)", async (compound) => {
  const { w } = createResourceViewerFixture();
  w.pages.registerPage({ ...w.pages.getPage("home")!, id: "another", ref: viewerPage("another"), path: "another" });
  const targets = [
    { kind: "page", page: viewerPage("another") },
    { kind: "page", page: viewerPage("reader"), resource: viewerResource("new") },
  ];
  await executeWorkbenchExtensionCommandResponse(
    {
      projectId: "project",
      workbench: w,
      executeCommand: () => ({
        outcome: {
          ok: true,
          status: "success",
          navigationRequests: compound ? [{ kind: "compound", targets }] : targets,
        },
      }),
    },
    "create",
    { region: "main", source: "panel-add" },
  );
  expect(w.pages.store.getState().activePageId).toBe("reader");
  expect(w.pages.getContent()?.resource?.id).toBe("new");
});

for (const compound of [false, true])
  test(`a Main Add keeps a panel's default region after changing trays (compound=${compound})`, async () => {
    const { w } = createResourceViewerFixture();
    w.pages.registerPage({ ...w.pages.getPage("home")!, id: "another", ref: viewerPage("another"), path: "another" });
    const targets = [
      { kind: "page", page: viewerPage("another") },
      { kind: "panel", panel: viewerPanel, resource: viewerResource("new") },
    ];
    await executeWorkbenchExtensionCommandResponse(
      {
        projectId: "project",
        workbench: w,
        executeCommand: () => ({
          outcome: {
            ok: true,
            status: "success",
            navigationRequests: compound ? [{ kind: "compound", targets }] : targets,
          },
        }),
      },
      "create",
      { region: "main", source: "panel-add" },
    );
    expect(w.layout.getActivePanel("side")?.resource?.id).toBe("new");
  });

test("a Main Add preserves standalone presentation after switching the same page to a different resource", async () => {
  const { w, openMain } = createResourceViewerFixture({ tabs: true, homePage: true });
  w.pages.registerPage({
    ...w.pages.getPage("reader")!,
    id: "note",
    ref: viewerPage("note"),
    path: "note",
    main: { kind: "view", view: { kind: "view", id: "reader" }, cardinality: "one", presentation: "page" },
  });
  await openMain("original");
  await executeWorkbenchExtensionCommandResponse(
    {
      projectId: "project",
      workbench: w,
      executeCommand: () => ({
        outcome: {
          ok: true,
          status: "success",
          navigationRequests: [
            { kind: "page", page: viewerPage("reader"), resource: viewerResource("new-reader") },
            { kind: "page", page: viewerPage("note"), resource: viewerResource("new-note") },
          ],
        },
      }),
    },
    "create",
    { region: "main", source: "panel-add" },
  );
  expect(w.pages.store.getState().activePageId).toBe("note");
  expect(w.pages.getContent()?.resource?.id).toBe("new-note");
});

for (const afterFirstResult of [false, true])
  test(`a Main Add leaves a newly opened tab tray alone (after first result=${afterFirstResult})`, async () => {
    const { w } = createResourceViewerFixture();
    w.pages.registerPage({ ...w.pages.getPage("home")!, id: "another", ref: viewerPage("another"), path: "another" });
    const openAnother = () => w.navigation.openPage({ page: viewerPage("another") });
    if (afterFirstResult) {
      const subscription = w.navigation.onDidOpenTarget(() => {
        subscription.dispose();
        void openAnother();
      });
    }
    const pending = Promise.withResolvers<unknown>();
    const result = executeWorkbenchExtensionCommandResponse(
      { projectId: "project", workbench: w, executeCommand: () => pending.promise },
      "create",
      { region: "main", source: "panel-add" },
    );
    if (!afterFirstResult) await openAnother();
    pending.resolve({
      outcome: {
        ok: true,
        status: "success",
        navigationRequests: ["first", "second"].map((id) => ({
          kind: "page",
          page: viewerPage("reader"),
          resource: viewerResource(id),
        })),
      },
    });
    await result;
    expect(w.pages.store.getState().activePageId).toBe("another");
    expect(w.layout.listPanelInstances("main")).toHaveLength(0);
  });

const setupPage = () => {
  const workbench = createWorkbench();
  const ticketsRef = { extensionId: "acme.planner", kind: "page" as const, id: "tickets" };
  const ticketRef = { extensionId: "acme.planner", kind: "page" as const, id: "ticket" };
  workbench.modes.registerMode({ id: "project", activate: () => undefined });
  workbench.views.registerView({
    id: "tickets",
    title: "Tickets",
    body: { kind: "react", render: () => null },
  });
  workbench.views.registerView({
    id: "ticket-detail",
    title: "Ticket detail",
    body: { kind: "react", render: () => null },
  });
  workbench.pages.registerPage({
    id: "tickets",
    ref: ticketsRef,
    path: "tickets",
    modeId: "project",
    main: {
      kind: "view",
      view: {
        kind: "view",
        id: "tickets",
      },
      cardinality: "one",
    },
    slots: [],
  });
  workbench.pages.registerPage({
    id: "ticket",
    ref: ticketRef,
    path: "ticket",
    modeId: "project",
    parentId: "tickets",
    resource: {
      kinds: [
        {
          kind: "resource-kind",
          id: "ticket",
        },
      ],
    },
    main: {
      kind: "view",
      view: {
        kind: "view",
        id: "ticket-detail",
      },
      cardinality: "one",
    },
    slots: [],
  });
  workbench.pageLocations.setProject("project-1");
  workbench.pageLocations.navigate({
    kind: "page",
    page: ticketRef,
    resource: {
      type: "ticket",
      id: "ticket-1",
      label: "PS-1 Ticket",
      extensionId: "acme.planner",
      projectId: "project-1",
    },
  });
  return workbench;
};
describe("executeWorkbenchExtensionCommand", () => {
  test("a command navigation result keeps the Add destination for the next command", async () => {
    const workbench = setupPage();
    workbench.shellPlacements.registerPlacement({
      id: "tool",
      region: "side",
      item: { kind: "view", view: { kind: "view", id: "ticket-detail" }, presence: "closed" },
    });
    workbench.commands.registerCommand(
      { id: "second", label: "Create tool" },
      {
        execute: (_args, context) => {
          expect(context?.source).toBe("panel-add");
          workbench.shellPlacements.openPlacement({ placementId: "tool", region: context?.region });
        },
      },
    );
    await executeWorkbenchExtensionCommandResponse(
      {
        projectId: "project-1",
        workbench,
        executeCommand: () => ({
          outcome: {
            ok: true,
            status: "success",
            navigationRequests: [
              {
                kind: "command",
                target: { command: { kind: "command", id: "second" } },
              },
            ],
          },
        }),
      },
      "create-tool",
      { region: "secondary", source: "panel-add" },
    );
    expect(workbench.layout.getActivePanel("secondary")).toBeDefined();
    expect(workbench.layout.listPanelInstances("side")).toEqual([]);
  });
  test("an Add command opens extension navigation results directly in the requested panel", async () => {
    const workbench = setupPage();
    const panel = { kind: "placement" as const, extensionId: "acme.planner", id: "tool" };
    workbench.modePlacements.registerPlacement({
      id: "tool",
      ref: panel,
      modeId: "project",
      region: "side",
      item: {
        kind: "binding",
        binding: {
          view: { kind: "view", id: "ticket-detail" },
          kinds: [{ kind: "resource-kind", id: "tool" }],
          cardinality: "many",
        },
      },
    });
    workbench.shell.setRegionOpen("side", true);
    const seen: number[] = [];
    const unsubscribe = workbench.layout.store.subscribe(() =>
      seen.push(workbench.layout.listPanelInstances("side").length),
    );
    await executeWorkbenchExtensionCommandResponse(
      {
        projectId: "project-1",
        workbench,
        executeCommand: () => ({
          outcome: {
            ok: true,
            status: "success",
            navigationRequests: [
              {
                kind: "compound",
                targets: [{ kind: "panel", panel, resource: { type: "tool", id: "created" }, open: "pin" }],
              },
            ],
          },
        }),
      },
      "create-tool",
      { region: "secondary" },
    );
    unsubscribe();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((count) => count === 0)).toBe(true);
    expect(workbench.layout.getActivePanel("secondary")?.resource?.id).toBe("created");
    expect(workbench.shell.getRegionState("side").open).toBe(true);
  });
  test("preserves the response envelope when navigation conversion rejects a target", async () => {
    const workbench = setupPage();
    const response = {
      outcome: {
        ok: true,
        status: "success",
        value: { id: "created" },
        navigationRequests: [{ kind: "href", href: "javascript:alert(1)" }],
      },
    };
    expect(
      await executeWorkbenchExtensionCommandResponse(
        { projectId: "project-1", workbench, executeCommand: () => response },
        "create",
      ),
    ).toBe(response);
    expect(workbench.notifications.listNotifications()).toHaveLength(1);
  });

  test("still rejects failed commands without applying their navigation", async () => {
    const workbench = setupPage();
    await expect(
      executeWorkbenchExtensionCommand(
        {
          projectId: "project-1",
          workbench,
          executeCommand: () => ({
            outcome: {
              ok: false,
              status: "error",
              error: { message: "Create failed" },
              navigationRequests: [
                { kind: "page", page: { kind: "page", id: "tickets", extensionId: "acme.planner" } },
              ],
            },
          }),
        },
        "create",
      ),
    ).rejects.toThrow("Create failed");
    expect(workbench.pages.store.getState().activePageId).toBe("ticket");
    expect(workbench.notifications.listNotifications()).toEqual([]);
  });

  test("keeps committed command success when navigation fails and continues later requests", async () => {
    const workbench = setupPage();
    const origin = workbench.layout.getLayout().regions.main.activeWidgetId;
    const created: string[] = [];
    const result = await executeWorkbenchExtensionCommand(
      {
        projectId: "project-1",
        workbench,
        executeCommand: () => {
          created.push("created");
          return {
            outcome: {
              ok: true,
              status: "success",
              value: { id: "created" },
              navigationRequests: [
                { kind: "panel", panel: { kind: "placement", id: "unavailable", extensionId: "acme.planner" } },
                { kind: "page", page: { kind: "page", id: "tickets", extensionId: "acme.planner" } },
              ],
            },
          };
        },
      },
      "create",
    );
    expect(result).toEqual({ id: "created" });
    expect(created).toEqual(["created"]);
    expect(workbench.pages.store.getState().activePageId).toBe("tickets");
    expect(workbench.notifications.listNotifications()).toEqual([
      expect.objectContaining({
        level: "error",
        inlineTarget: origin,
        message: expect.stringContaining("unavailable"),
      }),
    ]);
  });

  test("applies explicit navigation once while returning ordinary data", async () => {
    const workbench = setupPage();
    const value = { id: "created" };
    const result = await executeWorkbenchExtensionCommand(
      {
        projectId: "project-1",
        workbench,
        executeCommand: () => ({
          outcome: {
            ok: true,
            status: "success",
            value,
            navigationRequests: [{ kind: "page", page: { kind: "page", id: "tickets", extensionId: "acme.planner" } }],
          },
        }),
      },
      "create",
    );
    expect(result).toEqual(value);
    expect(workbench.pages.store.getState().activePageId).toBe("tickets");
  });

  test("returns target-shaped data without navigation", async () => {
    const workbench = setupPage();
    const value = { kind: "page", page: { kind: "page", id: "tickets", extensionId: "acme.planner" } };
    expect(
      await executeWorkbenchExtensionCommand(
        {
          projectId: "project-1",
          workbench,
          executeCommand: () => ({ outcome: { ok: true, status: "success", value } }),
        },
        "query",
      ),
    ).toEqual(value);
    expect(workbench.pages.store.getState().activePageId).toBe("ticket");
  });
});

describe("command result data", () => {
  test("preserves explicit navigation when command data includes deletion fields", async () => {
    const workbench = setupPage();
    const activeTicket = workbench.getPrimaryResource()!;
    const value = { id: activeTicket.id, deleted: true };
    const result = await executeWorkbenchExtensionCommand(
      {
        executeCommand: () => ({
          commandId: "pstdio.planner.command.delete-ticket",
          extensionId: "pstdio.planner",
          outcome: {
            ok: true,
            status: "success",
            value,
            navigationRequests: [
              {
                kind: "page",
                page: { kind: "page", id: "ticket", extensionId: "acme.planner" },
                resource: activeTicket,
              },
            ],
          },
        }),
        projectId: "project-1",
        workbench,
      },
      "pstdio.planner.command.delete-ticket",
      { resource: workbench.breadcrumbs.getItems()?.at(-1)?.resource },
    );
    expect(result).toEqual(value);
    expect(workbench.pages.store.getState().activePageId).toBe("ticket");
    expect(workbench.getPrimaryResource()).toEqual(activeTicket);
  });
});
