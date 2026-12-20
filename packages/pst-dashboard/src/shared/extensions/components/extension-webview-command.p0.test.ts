import { describe, expect, test } from "bun:test";
import { PstdioConnectionError } from "@pstdio/sdk/client";
import { createScopedQueryClient } from "@pstdio/sdk/extensions";
import {
  createWorkbenchWebviewHostAdapters,
  emptyWorkbenchExtensionMetadata,
  isWorkbenchWebviewReadCommand,
  registerWorkbenchExtensionContributions,
} from "@/workbench/public/extensions";
import { createWorkbench, getWorkbenchOperations } from "@/workbench/public/index";
import { createFrameCommandAdapters, executeWebviewCommand } from "./extension-webview-command";

test("the production frame forwards approval for its captured command and inputs", async () => {
  const workbench = createWorkbench();
  const projectId = "project";
  const commandId = "example.approvals.command.grant";
  const calls: unknown[] = [];
  const frame = createFrameCommandAdapters({
    workbench,
    projectId,
    declarations: () => ({
      commands: [
        { id: commandId, extensionId: "example.approvals", title: "Approve grant", requiresOwnerConfirmation: true },
      ],
    }),
    clearError() {},
    async execute(request) {
      calls.push(request);
      return { outcome: { ok: true, status: "success" } };
    },
  });
  const pending = frame.executeEditingCommand({ commandId, params: { destination: "selected" } });
  expect(calls).toHaveLength(0);
  const confirmation = workbench.commandPalette.store.getState().confirmation;
  expect(confirmation?.description).toContain("selected");
  confirmation?.resolve(true);
  await pending;
  expect(calls).toMatchObject([{ commandId, ownerConfirmed: true, params: { destination: "selected" } }]);
});

describe("executeWebviewCommand", () => {
  test("runs registered workbench commands in the host", async () => {
    const workbench = createWorkbench();
    const extensionCalls: unknown[] = [];
    workbench.commands.registerCommand(
      { id: "workbench.test.open", label: "Open" },
      {
        execute: (params, context) => ({ context, params, source: "workbench" }),
      },
    );
    const result = await executeWebviewCommand({
      commandId: "workbench.test.open",
      params: { modeId: "lab" },
      resource: { type: "ticket", id: "PS-1", label: "Ticket", metadata: { status: "open" } },
      workbench,
      executeExtensionCommand: async (input) => {
        extensionCalls.push(input);
      },
    });
    expect(result).toMatchObject({
      outcome: {
        ok: true,
        status: "success",
        value: {
          context: {
            resource: {
              id: "PS-1",
              type: "ticket",
              label: "Ticket",
              metadata: { status: "open" },
            },
          },
          params: { modeId: "lab" },
          source: "workbench",
        },
      },
    });
    expect(extensionCalls).toEqual([]);
  });
  test("sends extension commands to the project API", async () => {
    const workbench = createWorkbench();
    const extensionCalls: unknown[] = [];
    await executeWebviewCommand({
      commandId: "extension-lab.counter.bump",
      metadata: { sourcePanel: "lab" },
      params: { amount: 1 },
      resource: { type: "counter", id: "main" },
      workspaceId: "remote-workspace",
      workbench,
      executeExtensionCommand: async (input) => {
        extensionCalls.push(input);
      },
    });
    expect(extensionCalls).toEqual([
      {
        commandId: "extension-lab.counter.bump",
        metadata: { sourcePanel: "lab" },
        params: { amount: 1 },
        resource: { type: "counter", id: "main" },
        workspaceId: "remote-workspace",
      },
    ]);
  });
  test("keeps the command outcome envelope for extension commands registered in the workbench", async () => {
    const workbench = createWorkbench();
    const extensionCalls: unknown[] = [];
    const response = {
      commandId: "pstdio.extension-lab.command.counter.read",
      extensionId: "pstdio.extension-lab",
      outcome: { ok: true, status: "success", value: { counter: 1 } },
    };
    workbench.commands.registerCommand(
      { id: response.commandId, label: "Read counter" },
      { execute: () => response.outcome.value },
    );
    const result = await executeWebviewCommand({
      commandId: response.commandId,
      workbench,
      executeExtensionCommand: async (input) => {
        extensionCalls.push(input);
        return response;
      },
    });
    expect(result).toEqual(response);
    expect(extensionCalls).toEqual([{ commandId: response.commandId }]);
  });
});

test("webview command results replace the captured caller and return the successful response", async () => {
  const workbench = createWorkbench();
  const owner = "example.records";
  const panel = { kind: "placement" as const, extensionId: owner, id: "viewer" };
  const resource = (id: string) => ({ type: "record", id, extensionId: owner, projectId: "project" });
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.views.registerView({ id: "record", title: "Record", body: { kind: "react", render: () => null } });
  workbench.modePlacements.registerPlacement({
    id: "viewer",
    ref: panel,
    modeId: "project",
    region: "side",
    item: {
      kind: "binding",
      binding: {
        cardinality: "one",
        view: { kind: "view", id: "record" },
        kinds: [{ kind: "resource-kind", extensionId: owner, id: "record" }],
      },
    },
  });
  const page = { kind: "page" as const, extensionId: owner, id: "home" };
  workbench.pages.registerPage({
    id: "home",
    ref: page,
    path: "",
    modeId: "project",
    main: { kind: "panels" },
    slots: [],
  });
  workbench.pageLocations.setProject("project");
  workbench.pageLocations.navigate({ kind: "page", page });
  workbench.modePlacements.openPlacement({ panel, resource: resource("draft") });
  const caller = workbench.layout.getActivePanel("side")!;
  const commandId = `${owner}.command.read-next`;
  const declarations = {
    commands: [{ id: commandId, extensionId: owner, title: "Read next record", readOnly: true as const }],
  };
  const response = {
    outcome: {
      status: "success",
      value: "next record",
      navigationRequests: [
        { kind: "viewer", operation: "replace", from: resource("draft"), resource: resource("created") },
      ],
    },
  };
  const frame = createFrameCommandAdapters({
    workbench,
    projectId: "project",
    placement: caller.placementIdentity,
    declarations: () => declarations,
    clearError() {},
    execute: async (_request, _signal, canPresent) => {
      expect(canPresent?.()).toBe(true);
      return response;
    },
  });
  const commands = createWorkbenchWebviewHostAdapters({
    workbench,
    projectId: "project",
    placement: caller,
    isBackgroundRead: (id) => isWorkbenchWebviewReadCommand(id, declarations),
    executeCommand: frame.executeCommand,
  });
  expect(await commands.executeCommand({ commandId }, undefined)).toBe(response);
  expect(workbench.layout.getActivePanel("side")?.instanceId).toBe(caller.instanceId);
  expect(workbench.layout.getActivePanel("side")?.resource?.id).toBe("created");
});

test("applies extension navigation once and preserves the webview response", async () => {
  const workbench = createWorkbench();
  workbench.pageLocations.setProject("project");
  let navigations = 0;
  workbench.commands.registerCommand(
    { id: "workbench.test.open", label: "Open" },
    {
      execute: () => {
        navigations += 1;
      },
    },
  );
  const response = {
    commandId: "example.notes.command.create",
    extensionId: "example.notes",
    outcome: {
      ok: true,
      status: "success",
      value: { id: "note" },
      navigationRequests: [
        { kind: "command", target: { command: { kind: "command", extensionId: "pstdio", id: "workbench.test.open" } } },
      ],
    },
  };
  const result = await executeWebviewCommand({
    commandId: response.commandId,
    projectId: "project",
    workbench,
    executeExtensionCommand: async () => response,
  });
  expect(navigations).toBe(1);
  expect(result).toBe(response);
});

test("switching projects revokes reads from a frame without a placement even after returning", async () => {
  const workbench = createWorkbench();
  const projectId = "project";
  const extensionId = "example.notes";
  const commandId = `${extensionId}.command.read`;
  const started = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  const outcomes: boolean[] = [];
  workbench.pageLocations.setProject(projectId);
  const frame = createFrameCommandAdapters({
    workbench,
    projectId,
    declarations: () => ({ commands: [{ id: commandId, extensionId, title: "Read", readOnly: true }] }),
    clearError() {},
    async execute(_request, _signal, canPresent) {
      started.resolve();
      await finished.promise;
      outcomes.push(canPresent?.() === true);
      return { outcome: { status: "success", value: "project data" } };
    },
  });
  const adapters = createWorkbenchWebviewHostAdapters({
    workbench,
    projectId,
    extensionId,
    isBackgroundRead: (id) => id === commandId,
    executeCommand: frame.executeCommand,
  });
  try {
    const pending = adapters.executeCommand({ commandId }, undefined);
    await started.promise;
    workbench.pageLocations.setProject("other");
    workbench.pageLocations.setProject(projectId);
    finished.resolve();
    await expect(pending).rejects.toThrow("no longer open");
    expect(outcomes).toEqual([false]);
  } finally {
    finished.resolve();
    await workbench.dispose();
  }
});

test("a retained webview can read in the background without starting a write or opening another page", async () => {
  const workbench = createWorkbench();
  const extensionId = "example.notes";
  const page = (id: string) => ({ kind: "page" as const, extensionId, id });
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.views.registerView({ id: "notes", title: "Notes", body: { kind: "react", render: () => null } });
  for (const id of ["notes", "home", "details"])
    workbench.pages.registerPage({
      id,
      ref: page(id),
      title: id,
      path: id,
      modeId: "project",
      main: { kind: "view", view: { kind: "view", id: "notes" }, cardinality: "one", presentation: "page" },
      slots: [],
    });
  const navigate = (id: string) => workbench.pageLocations.navigate({ kind: "page", page: page(id) });
  const projectId = "project";
  const read = `${extensionId}.command.read`;
  const write = `${extensionId}.command.write`;
  const rename = `${extensionId}.command.rename`;
  const create = `${extensionId}.command.create`;
  const legacy = `${extensionId}.command.legacy`;
  const copy = `${extensionId}.command.copy`;
  const declarations = {
    commands: [
      { id: read, extensionId, title: "Read note", readOnly: true },
      { id: write, extensionId, title: "Save note", mutating: true },
      {
        id: rename,
        extensionId,
        title: "Rename note",
        readOnly: true,
        resourceMutation: { kind: "rename", resourceType: "note", idParam: "id", labelParam: "title" },
      },
      { id: create, extensionId, title: "Create note", readOnly: true },
      { id: legacy, extensionId, title: "Legacy command" },
      { id: copy, extensionId, title: "Copy note", readOnly: true, copyResultToClipboard: true },
    ],
    keybindings: [
      {
        id: `${extensionId}.keybinding.create`,
        extensionId,
        layer: "create",
        action: { kind: "command", target: { command: { kind: "command", id: "create", extensionId } } },
        key: "N",
        canonicalChord: "N",
        parsed: { key: "N", ctrl: false, shift: false, alt: false, meta: false, modifiers: [] },
      },
    ],
  } satisfies NonNullable<Parameters<typeof isWorkbenchWebviewReadCommand>[1]>;
  const response = {
    outcome: { status: "success", value: "note", navigationRequests: [{ kind: "page", page: page("details") }] },
  };
  const requests: string[] = [];
  const presentation: boolean[] = [];
  const holdRead = () => ({ started: Promise.withResolvers<void>(), finish: Promise.withResolvers<void>() });
  let held: ReturnType<typeof holdRead> | undefined;
  let frameVisibility = { visible: true };
  try {
    workbench.pageLocations.setProject(projectId);
    navigate("notes");
    const placement = workbench.pages.getContent()!;
    const frame = createFrameCommandAdapters({
      workbench,
      projectId,
      placement: placement.placementIdentity,
      declarations: () => declarations,
      captureFrameVisibility: () => {
        const captured = frameVisibility;
        return () => captured.visible && frameVisibility === captured;
      },
      clearError() {},
      execute: async ({ commandId }, _signal, canPresent) => {
        requests.push(commandId);
        if (held) {
          held.started.resolve();
          await held.finish.promise;
        }
        if (canPresent) presentation.push(canPresent());
        return commandId === legacy ? { outcome: { status: "success" } } : response;
      },
    });
    const adapters = createWorkbenchWebviewHostAdapters({
      workbench,
      placement: { ...placement, instanceId: placement.widgetId, panelId: placement.contributionId, closable: false },
      projectId,
      extensionId,
      isBackgroundRead: (commandId) => isWorkbenchWebviewReadCommand(commandId, declarations),
      executeCommand: frame.executeCommand,
    });

    navigate("home");
    expect(await adapters.executeCommand({ commandId: read }, undefined)).toBe(response);
    for (const commandId of [write, rename, create, copy, "unknown.command.unknown"])
      await expect(adapters.executeCommand({ commandId }, undefined)).rejects.toThrow("no longer open");
    await adapters.navigation.open({ kind: "page", page: page("details") });
    expect(workbench.pages.store.getState().location?.page).toEqual(page("home"));
    expect(requests).toEqual([read]);

    const resumed = adapters.executeCommand({ commandId: legacy }, new AbortController().signal);
    await Promise.resolve();
    expect(requests).toEqual([read]);
    navigate("notes");
    workbench.activation.setActive(false);
    await Promise.resolve();
    expect(requests).toEqual([read]);
    workbench.activation.setActive(true);
    await expect(resumed).resolves.toEqual({ outcome: { status: "success" } });
    expect(requests).toEqual([read, legacy]);

    for (const initiallyVisible of [false, true]) {
      navigate(initiallyVisible ? "notes" : "home");
      held = holdRead();
      const completion = adapters.executeCommand({ commandId: read }, undefined);
      await held.started.promise;
      if (initiallyVisible) navigate("home");
      navigate("notes");
      held.finish.resolve();
      expect(await completion).toBe(response);
      expect(workbench.pages.store.getState().location?.page).toEqual(page("notes"));
    }

    held = holdRead();
    const hiddenHeader = adapters.executeCommand({ commandId: read }, undefined);
    await held.started.promise;
    frameVisibility = { visible: false };
    held.finish.resolve();
    expect(await hiddenHeader).toBe(response);
    expect(workbench.pages.store.getState().location?.page).toEqual(page("notes"));

    held = holdRead();
    const acceptedEdit = frame.executeEditingCommand({ commandId: write });
    await held.started.promise;
    navigate("home");
    held.finish.resolve();
    expect(await acceptedEdit).toBe(response);
    expect(workbench.pages.store.getState().location?.page).toEqual(page("home"));

    held = holdRead();
    const pending = adapters.executeCommand({ commandId: read }, undefined);
    await held.started.promise;
    workbench.pageLocations.setProject("other");
    workbench.pageLocations.setProject(projectId);
    navigate("notes");
    held.finish.resolve();
    await expect(pending).rejects.toThrow("no longer open");
    await expect(adapters.executeCommand({ commandId: read }, undefined)).rejects.toThrow("no longer open");
    expect(requests).toEqual([read, legacy, read, read, read, write, read]);
    expect(presentation).toEqual([false, false, false, false, false]);
  } finally {
    await workbench.dispose();
  }
});

test("dashboard webviews receive structured command rejections", async () => {
  const response = {
    outcome: { ok: false, status: "rejected", code: "needs_review", reason: "Review first", data: { revision: 2 } },
  };
  expect(
    await executeWebviewCommand({
      commandId: "notes.command.save",
      projectId: "project",
      workbench: createWorkbench(),
      executeExtensionCommand: async () => response,
    }),
  ).toEqual(response);
});

test("dashboard native commands receive resource and cancellation context", async () => {
  const workbench = createWorkbench();
  const controller = new AbortController();
  workbench.commands.registerCommand(
    { id: "native.read", label: "Read" },
    { execute: (_params, context) => ({ resource: context?.resource, aborted: context?.signal?.aborted }) },
  );
  controller.abort();
  const result = await executeWebviewCommand({
    commandId: "native.read",
    resource: { type: "note", id: "1" },
    signal: controller.signal,
    workbench,
    executeExtensionCommand: async () => {
      throw new Error("Unexpected API call");
    },
  });
  expect(result).toMatchObject({ outcome: { value: { resource: { type: "note", id: "1" }, aborted: true } } });
});

test("the dashboard workspace form retains one unresolved create across reopened webviews", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const workbench = createWorkbench({ queries });
  workbench.pageLocations.setProject("project");
  const params = { providerId: "provider", params: { name: "Draft workspace" } };
  let writes = 0;
  const input = {
    commandId: "pstdio.workspaces.command.create",
    projectId: "project",
    params,
    workbench,
    executeExtensionCommand: async () => {
      writes++;
      throw new PstdioConnectionError(new Error("Workspace response lost"));
    },
  };
  try {
    for (let opening = 0; opening < 2; opening++) {
      expect(await executeWebviewCommand(input)).toMatchObject({
        outcome: { status: "error", code: "workspace_create_unconfirmed" },
      });
    }
    expect(writes).toBe(1);
    expect(getWorkbenchOperations(queries).getSnapshot().recovery).toMatchObject([
      { title: "Create workspace", status: "unknown", draft: { params } },
    ]);
  } finally {
    await workbench.dispose();
    queries.dispose();
  }
});

test("an extension create in a dashboard webview shares its recovery with the native command", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const workbench = createWorkbench({ queries });
  workbench.pageLocations.setProject("project");
  const extensionId = "example.notes";
  const commandId = `${extensionId}.command.create`;
  const declarations = {
    ...emptyWorkbenchExtensionMetadata,
    commands: [{ id: commandId, extensionId, title: "Create note" }],
    keybindings: [
      {
        id: `${extensionId}.keybinding.create`,
        extensionId,
        layer: "create",
        action: { kind: "command", target: { command: { kind: "command", id: "create", extensionId } } },
        key: "N",
        canonicalChord: "N",
        parsed: { key: "N", ctrl: false, shift: false, alt: false, meta: false, modifiers: [] },
      },
    ],
  } satisfies Parameters<typeof registerWorkbenchExtensionContributions>[0]["metadata"];
  let nativeWrites = 0;
  const registration = registerWorkbenchExtensionContributions({
    metadata: declarations,
    projectId: "project",
    queries,
    workbench,
    executeCommand: () => {
      nativeWrites++;
      return {};
    },
  });
  const input = { commandId, projectId: "project", params: { title: "Draft note" }, workbench, declarations };
  const rejected = {
    outcome: { ok: false, status: "rejected", code: "review", reason: "Review first", data: { revision: 2 } },
  };
  try {
    expect(await executeWebviewCommand({ ...input, executeExtensionCommand: async () => rejected })).toBe(rejected);
    expect(
      await executeWebviewCommand({
        ...input,
        executeExtensionCommand: async () => {
          throw new PstdioConnectionError(new Error("Note response lost"));
        },
      }),
    ).toMatchObject({ outcome: { code: "resource_create_unconfirmed" } });
    await expect(workbench.commands.executeCommand(commandId, { title: "Another draft" })).rejects.toMatchObject({
      name: "UnresolvedSubmissionError",
    });
    expect(nativeWrites).toBe(0);
    expect(getWorkbenchOperations(queries).getSnapshot().recovery.at(-1)).toMatchObject({
      title: "Create note",
      status: "unknown",
      draft: input.params,
    });
  } finally {
    registration.dispose();
    await workbench.dispose();
    queries.dispose();
  }
});

test("declared extension actions share foreground progress while editing keeps its existing journal", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const workbench = createWorkbench({ queries });
  workbench.pageLocations.setProject("project");
  const operations = getWorkbenchOperations(queries);
  const commandId = "example.artifacts.command.publish";
  const metadata = {
    ...emptyWorkbenchExtensionMetadata,
    commands: [{ id: commandId, extensionId: "example.artifacts", title: "Publish artifact", mutating: true }],
  };
  let nativeWrites = 0;
  const registration = registerWorkbenchExtensionContributions({
    workbench,
    projectId: "project",
    queries,
    metadata,
    executeCommand: () => {
      nativeWrites++;
      return { outcome: { status: "success", ok: true } };
    },
  });
  const held = Promise.withResolvers<never>();
  const sent = Promise.withResolvers<void>();
  let commandWrites = 0;
  let editingWrites = 0;
  let writeSignal: AbortSignal | undefined;
  const frame = createFrameCommandAdapters({
    workbench,
    projectId: "project",
    declarations: () => metadata,
    clearError() {},
    execute: async ({ params }, signal) => {
      if (params?.source === "editor") {
        editingWrites++;
        return { outcome: { status: "success", ok: true } };
      }
      commandWrites++;
      writeSignal = signal;
      sent.resolve();
      return held.promise;
    },
  });
  try {
    const signal = new AbortController();
    const publish = Promise.resolve(
      frame.executeCommand({ commandId, params: { source: "form" } }, signal.signal),
    ).catch((error: unknown) => error);
    await sent.promise;
    expect(operations.getSnapshot().pending).toMatchObject([
      { title: "Publish artifact", status: "writing", showPending: true },
    ]);
    await expect(workbench.commands.executeCommand(commandId)).rejects.toThrow("still pending");
    await frame.executeEditingCommand({ commandId, params: { source: "editor" } });
    expect(operations.getSnapshot().pending).toHaveLength(1);
    signal.abort();
    expect(writeSignal?.aborted).toBe(false);
    const lost = new PstdioConnectionError(new Error("Response lost"));
    held.reject(lost);
    expect(await publish).toBe(lost);
    expect(operations.getSnapshot().recovery).toMatchObject([
      { status: "unknown", draft: { commandId }, canCheck: false },
    ]);
    expect(operations.getSnapshot().recovery[0]?.draft).toEqual({ commandId });
    expect(nativeWrites).toBe(0);
    expect(commandWrites).toBe(1);
    expect(editingWrites).toBe(1);
  } finally {
    registration.dispose();
    await workbench.dispose();
    queries.dispose();
  }
});
