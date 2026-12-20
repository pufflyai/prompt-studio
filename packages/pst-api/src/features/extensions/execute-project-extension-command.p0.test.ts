import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { defineKeybinding } from "@pstdio/sdk/extensions";
import { apiLogger } from "../../lib/logger";
import { expectRejection } from "../../test-utils/expect-rejection";
import { executeProjectExtensionCommand } from "./execute-project-extension-command";
import { createWorkspaceContextFixture } from "./workspace-context.test-fixture";

let fixture: Awaited<ReturnType<typeof createWorkspaceContextFixture>>;
beforeEach(async () => {
  fixture = await createWorkspaceContextFixture();
});
afterEach(async () => {
  await fixture.cleanup();
});

const execute = (body = {}) =>
  executeProjectExtensionCommand(fixture.deps, {
    projectId: "project-1",
    commandId: "example.context.command.inspect",
    body,
  });

test("resource-resolved parameters reach commands invoked directly through the API", async () => {
  const snapshot = await fixture.deps.extensionRuntimeCatalog.get("project-1");
  const command = snapshot.runtime.commands[0]!;
  command.params = { noteId: { type: "text", required: true, resolvedFrom: "resource" } };
  command.run = async (_ctx, params) => params;
  const body = { resource: { type: "note", id: "current-note" } };
  expect((await execute(body)).outcome).toMatchObject({ ok: true, value: { noteId: "current-note" } });
  expect((await execute({ ...body, params: { noteId: "explicit-note" } })).outcome).toMatchObject({
    ok: true,
    value: { noteId: "explicit-note" },
  });
});

test("a read-only request checks the current handler and target project before running", async () => {
  const snapshot = await fixture.deps.extensionRuntimeCatalog.get("project-1");
  const command = snapshot.runtime.commands[0]!;
  let invocations = 0;
  command.run = async () => ++invocations;
  command.readOnly = true;
  const foreign = { type: "note", id: "another-note", projectId: "project-2" };
  expect((await execute({ requireReadOnly: true, resource: foreign })).outcome).toMatchObject({
    status: "rejected",
    code: "command_resource_outside_project",
  });
  expect((await execute({ requireReadOnly: true })).outcome).toMatchObject({ status: "success", value: 1 });
  const action = {
    kind: "command",
    target: { command: { kind: "command", extensionId: command.extensionId, id: command.localId } },
  } as const;
  snapshot.runtime.keybindings.push({
    id: `${command.extensionId}.keybinding.create`,
    localId: "create",
    extensionId: command.extensionId,
    name: command.name,
    sourcePath: command.sourcePath,
    action,
    contribution: defineKeybinding({ id: "create", key: "C", layer: "create", action }),
    canonicalChord: "C",
    parsed: { key: "C", ctrl: false, shift: false, alt: false, meta: false, modifiers: [] },
  });
  expect((await execute({ requireReadOnly: true })).outcome).toMatchObject({
    status: "rejected",
    code: "command_read_required",
  });
  snapshot.runtime.keybindings.pop();
  command.mutating = true;
  expect((await execute({ requireReadOnly: true })).outcome).toMatchObject({
    status: "rejected",
    code: "command_read_required",
  });
  expect(invocations).toBe(1);
});

test("an omitted workspace uses the trusted default workspace in the command context", async () => {
  const result = await execute();
  expect(result.outcome).toMatchObject({
    status: "success",
    value: {
      workspaceId: fixture.workspace.id,
      repoPath: null,
      text: "selected folder",
    },
  });
});

test("a remote default never mounts a local path", async () => {
  Object.assign(fixture.workspace, { execution_kind: "remote", root_path: fixture.root });
  expect((await execute()).outcome).toMatchObject({
    status: "success",
    value: {
      workspaceId: fixture.workspace.id,
      repoPath: null,
      text: null,
    },
  });
});

test("cancelling a workspace lookup prevents command execution", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const controller = new AbortController();
  const deps = {
    ...fixture.deps,
    workspaceService: {
      ...fixture.deps.workspaceService,
      getDefault: async () => {
        entered.resolve();
        await release.promise;
        return fixture.workspace;
      },
    },
  };
  const executing = executeProjectExtensionCommand(deps, {
    projectId: "project-1",
    commandId: "example.context.command.inspect",
    body: {},
    signal: controller.signal,
  });
  await entered.promise;
  controller.abort();
  release.resolve();
  await executing.catch(() => undefined);
  await expectRejection(executing).toMatchObject({ name: "AbortError" });
});

test("streamed commands deliver chunks and still return the final outcome", async () => {
  const snapshot = await fixture.deps.extensionRuntimeCatalog.get("project-1");
  const command = snapshot.runtime.commands[0]!;
  command.stream = { kind: "stream" };
  command.run = async (ctx) => {
    await ctx.stream.write({ line: 1 });
    await ctx.stream.write({ line: 2 });
    return 2;
  };
  const chunks: unknown[] = [];
  const response = await executeProjectExtensionCommand(fixture.deps, {
    projectId: "project-1",
    commandId: command.id,
    body: {},
    onChunk: async (chunk) => {
      chunks.push(chunk);
    },
  });
  expect(chunks).toEqual([{ line: 1 }, { line: 2 }]);
  expect(response.outcome).toMatchObject({ ok: true, value: 2 });
});

test("a running automation command refreshes open views before it finishes", async () => {
  const snapshot = await fixture.deps.extensionRuntimeCatalog.get("project-1");
  const command = snapshot.runtime.commands[0]!;
  const published: unknown[] = [];
  const emitted = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  command.automation = true;
  command.run = async (ctx) => {
    await ctx.events.emit("example.context.changed", {});
    emitted.resolve();
    await finish.promise;
    return "stopped";
  };
  spyOn(fixture.deps.eventBus, "emit").mockImplementation((_table, _op, data) => {
    if ((data as { eventId?: string }).eventId === "example.context.changed") published.push(data);
  });
  const running = executeProjectExtensionCommand(fixture.deps, {
    projectId: "project-1",
    commandId: command.id,
    body: { source: "automation" },
  });
  await emitted.promise;
  const whileRunning = published.length;
  finish.resolve();
  expect(whileRunning).toBe(1);
  expect((await running).outcome).toMatchObject({ ok: true, value: "stopped" });
  expect(published).toHaveLength(1);
});

test("a finite API command refreshes views once it finishes", async () => {
  const snapshot = await fixture.deps.extensionRuntimeCatalog.get("project-1");
  const command = snapshot.runtime.commands[0]!;
  const published: unknown[] = [];
  let duringRun = -1;
  command.run = async (ctx) => {
    await ctx.events.emit("example.context.changed", {});
    duringRun = published.length;
  };
  spyOn(fixture.deps.eventBus, "emit").mockImplementation((_table, _op, data) => {
    if ((data as { eventId?: string }).eventId === "example.context.changed") published.push(data);
  });
  await executeProjectExtensionCommand(fixture.deps, { projectId: "project-1", commandId: command.id, body: {} });
  expect(duringRun).toBe(0);
  expect(published).toEqual([expect.objectContaining({ eventId: "example.context.changed" })]);
});

test("ordinary execution drops chunks from a streaming command", async () => {
  const snapshot = await fixture.deps.extensionRuntimeCatalog.get("project-1");
  const command = snapshot.runtime.commands[0]!;
  command.stream = { kind: "stream" };
  command.run = async (ctx) => {
    await ctx.stream.write({ line: 1 });
    return "done";
  };
  expect((await execute()).outcome).toMatchObject({ ok: true, value: "done" });
});

test("closing project admission cancels a command stream before draining its work lease", async () => {
  const snapshot = await fixture.deps.extensionRuntimeCatalog.get("project-1");
  const command = snapshot.runtime.commands[0]!;
  command.stream = { kind: "stream" };
  const ready = Promise.withResolvers<void>();
  let signal!: AbortSignal;
  command.run = async (ctx) => {
    signal = ctx.signal!;
    ready.resolve();
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  };
  const controller = new AbortController();
  const executing = executeProjectExtensionCommand(fixture.deps, {
    projectId: "project-1",
    commandId: command.id,
    body: {},
    signal: controller.signal,
    onChunk: async () => {},
  });
  const work = fixture.deps.projectService.work;
  try {
    await ready.promise;
    work.freeze("another-project");
    expect(signal.aborted).toBe(false);
    work.freeze("project-1");
    expect(signal.aborted).toBe(true);
    await work.drain("project-1");
    expect((await executing).outcome).toMatchObject({ ok: false, code: "command_stream_cancelled" });
    await expectRejection(execute()).toThrow("removing");
    work.release("project-1");
    command.run = async () => "available again";
    expect((await execute()).outcome.ok).toBe(true);
  } finally {
    controller.abort();
    await executing;
    work.release("project-1");
    work.release("another-project");
  }
});

test("command warnings reach the host log with the command owner", async () => {
  const snapshot = await fixture.deps.extensionRuntimeCatalog.get("project-1");
  snapshot.runtime.commands[0]!.run = async (ctx) => {
    ctx.logger.warn("command warning", { detail: "saved" });
  };
  const warn = spyOn(apiLogger, "warn");
  try {
    await execute();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ extensionId: "example.context", metadata: { detail: "saved" } }),
      "command warning",
    );
  } finally {
    warn.mockRestore();
  }
});

test("a stream whose subscriber leaves is not logged as a failed command; a handler error is", async () => {
  const snapshot = await fixture.deps.extensionRuntimeCatalog.get("project-1");
  const command = snapshot.runtime.commands[0]!;
  command.stream = { kind: "stream" };
  const ready = Promise.withResolvers<void>();
  command.run = async (ctx) => {
    ready.resolve();
    const signal = ctx.signal!;
    await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  };
  const error = spyOn(apiLogger, "error");
  const failures = () =>
    error.mock.calls.filter(([fields]) => (fields as { event?: string }).event === "extension.command.failed");
  try {
    const subscriber = new AbortController();
    const watching = executeProjectExtensionCommand(fixture.deps, {
      projectId: "project-1",
      commandId: command.id,
      body: {},
      signal: subscriber.signal,
      onChunk: async () => {},
    });
    await ready.promise;
    subscriber.abort();
    expect((await watching).outcome).toMatchObject({ ok: false, code: "command_stream_cancelled" });
    expect(failures()).toEqual([]);

    command.run = async () => {
      throw new Error("watch broke");
    };
    expect((await execute()).outcome).toMatchObject({ ok: false, code: "handler_threw" });
    expect(failures()).toMatchObject([
      [{ commandId: command.id, err: { message: "watch broke" } }, "Extension command failed"],
    ]);
  } finally {
    error.mockRestore();
  }
});
