import { describe, expect, test } from "bun:test";
import { createContextKeyService } from "../../shared/context/context-key-service";
import { createCommandRegistry } from "./command-registry";

describe("createCommandRegistry", () => {
  test("rejects captured commands after their project changes", async () => {
    let projectId = "a";
    const commands = createCommandRegistry({ getProjectId: () => projectId });
    let calls = 0;
    commands.registerCommand({ id: "create", label: "Create" }, { execute: () => ++calls });
    const captured = { projectId };
    projectId = "b";
    await expect(commands.executeCommand("create", undefined, captured)).rejects.toThrow("project");
    expect(calls).toBe(0);
    await expect(commands.executeCommand("create", undefined, { projectId })).resolves.toBe(1);
  });
  test("checks availability against the same subject used for execution", async () => {
    const commands = createCommandRegistry();
    const context = { resource: { type: "note", id: "b" } };
    commands.registerCommand(
      { id: "rename", label: "Rename" },
      {
        execute: (_args, execution) => execution?.resource?.id,
        isEnabled: (_args, execution) => execution?.resource?.id === "b",
      },
    );
    expect(commands.isCommandEnabled("rename", undefined, context)).toBe(true);
    await expect(commands.executeCommand("rename", undefined, context)).resolves.toBe("b");
  });
  test("executes registered commands and exposes contribution metadata", async () => {
    const commands = createCommandRegistry();
    commands.registerCommand(
      {
        id: "sessions.open",
        label: "Open Session",
        category: "Sessions",
      },
      {
        execute: async (args: { id: string }) => `opened:${args.id}`,
        isEnabled: (args: { id: string }) => args.id.length > 0,
        isVisible: (args: { id: string }) => args.id !== "hidden",
      },
      { source: "module", ownerId: "pstdio.sessions", priority: 10 },
    );
    await expect(commands.executeCommand("sessions.open", { id: "abc" })).resolves.toBe("opened:abc");
    expect(commands.isCommandEnabled("sessions.open", { id: "" })).toBe(false);
    expect(commands.isCommandVisible("sessions.open", { id: "hidden" })).toBe(false);
    expect(commands.getCommand("sessions.open")).toMatchObject({
      command: { id: "sessions.open", label: "Open Session" },
      ownerId: "pstdio.sessions",
      source: "module",
    });
  });
  test("prepares command args and reports intermediate values before execution", async () => {
    const commands = createCommandRegistry();
    const reported: unknown[] = [];
    commands.registerCommand(
      { id: "files.read", label: "Read files" },
      {
        prepareArgs: async (
          args: {
            files: string | string[];
          },
          _context,
          onArgsChange,
        ) => {
          onArgsChange?.({ files: "uploading" });
          return { ...args, files: ["ref-1"] };
        },
        execute: (args) => args,
      },
    );
    await expect(
      commands.prepareCommandArgs("files.read", { files: "queued" }, undefined, (args) => reported.push(args)),
    ).resolves.toEqual({ files: ["ref-1"] });
    expect(reported).toEqual([{ files: "uploading" }]);
  });
  test("rejects duplicate command ids until a registration is disposed", async () => {
    const commands = createCommandRegistry();
    const first = commands.registerCommand({ id: "resource.open", label: "Open Resource" }, { execute: () => "first" });
    expect(() =>
      commands.registerCommand({ id: "resource.open", label: "Open Resource Again" }, { execute: () => "second" }),
    ).toThrow("Command already registered: resource.open");
    first.dispose();
    commands.registerCommand({ id: "resource.open", label: "Open Resource Again" }, { execute: () => "second" });
    await expect(commands.executeCommand("resource.open")).resolves.toBe("second");
  });
  test("filters command visibility through context keys", () => {
    const context = createContextKeyService();
    const commands = createCommandRegistry({ context });
    commands.registerCommand(
      { id: "project.close", label: "Close Project", when: "activeWorkbenchMode == project && !inputFocus" },
      { execute: () => undefined },
    );
    context.set("activeWorkbenchMode", "project");
    context.set("inputFocus", true);
    expect(commands.isCommandVisible("project.close")).toBe(false);
    context.set("inputFocus", false);
    expect(commands.isCommandVisible("project.close")).toBe(true);
  });
});

test("extension catalogs register and retire as atomic command sets", () => {
  const commands = createCommandRegistry();
  const updates: number[] = [];
  const stop = commands.store.subscribe(({ commands }) => updates.push(Object.keys(commands).length));
  const entries = ["first", "second"].map((id) => ({
    command: { id, label: id },
    handler: { execute: () => id },
    metadata: { ownerId: "tool" },
  }));
  const before = commands.store.getState().commands;
  const catalog = commands.registerCommands(entries);
  const loaded = commands.store.getState().commands;
  expect(loaded.first.ownerId).toBe("tool");
  expect(() =>
    commands.registerCommands([{ ...entries[0], command: { id: "next", label: "Next" } }, entries[1]]),
  ).toThrow("Command already registered");
  expect(commands.getCommand("next")).toBeUndefined();
  catalog.dispose();
  catalog.dispose();
  stop();
  expect(updates).toEqual([2, 0]);
  expect(Object.keys(before)).toEqual([]);
  expect(Object.keys(loaded)).toEqual(["first", "second"]);
});

test("unconditional visibility consults the handler without enumerating unrelated resource metadata", () => {
  const commands = createCommandRegistry();
  const context = {
    resource: {
      type: "document",
      id: "chosen",
      metadata: {
        get unrelated(): string {
          throw new Error("Unconditional command read unrelated metadata");
        },
      },
    },
  };
  commands.registerCommand(
    { id: "open", label: "Open" },
    { execute() {}, isVisible: (args, current) => args === "show" && current === context },
  );
  expect(commands.isCommandVisible("open", "show", context)).toBe(true);
  expect(commands.isCommandVisible("open", "hide", context)).toBe(false);
  expect(commands.isCommandVisible("open", "show")).toBe(false);
});

test("an explicit empty subject never borrows the active resource's metadata", () => {
  const context = createContextKeyService();
  const commands = createCommandRegistry({ context });
  context.set("workbench.resource.metadata.allowed", true);
  commands.registerCommand(
    { id: "inspect", label: "Inspect", when: "workbench.resource.metadata.allowed" },
    { execute() {} },
  );
  expect(commands.isCommandVisible("inspect")).toBe(true);
  expect(commands.isCommandVisible("inspect", undefined, {})).toBe(false);
  context.delete("workbench.resource.metadata.allowed");
  expect(commands.isCommandVisible("inspect")).toBe(false);
  const resource = { type: "document", id: "selected", metadata: { allowed: true } };
  expect(commands.isCommandVisible("inspect", undefined, { resource })).toBe(true);
  expect(context.get("workbench.resource.metadata.allowed")).toBeUndefined();
});
