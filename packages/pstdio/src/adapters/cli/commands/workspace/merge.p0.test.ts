import { describe, expect, mock, test } from "bun:test";
import yargs from "yargs/yargs";
import { builder, createHandler } from "./merge";

const baseDeps = {
  cwd: () => "/repo",
  findProjectRoot: () => "/repo" as string | null,
  readConfig: () => ({ project_id: "proj-1" }) as { project_id: string } | null,
  mergeWorkspace: mock(async () => {}),
};

describe("workspaces merge", () => {
  test("delegates to mergeWorkspace", async () => {
    const mergeWorkspace = mock(async () => {});

    const handler = createHandler({ ...baseDeps, mergeWorkspace });
    await handler({ id: "PS-1_A1", _: [], $0: "" } as never);

    expect(mergeWorkspace).toHaveBeenCalledWith({
      projectId: "proj-1",
      workspaceShorthand: "PS-1_A1",
      deleteAfter: undefined,
    });
  });

  test("passes deleteAfter flag", async () => {
    const mergeWorkspace = mock(async () => {});

    const handler = createHandler({ ...baseDeps, mergeWorkspace });
    await handler({ id: "PS-1_A1", "delete-workspace": true, _: [], $0: "" } as never);

    expect(mergeWorkspace).toHaveBeenCalledWith({
      projectId: "proj-1",
      workspaceShorthand: "PS-1_A1",
      deleteAfter: true,
    });
  });

  test.each([
    "--replay-commit",
    "--replay-commit=",
    "--cleanup-commit",
    "--cleanup-commit=",
  ])("rejects a missing commit: %s", async (option) => {
    const mergeWorkspace = mock(async () => {});
    const handler = createHandler({ ...baseDeps, mergeWorkspace });
    const parser = yargs()
      .exitProcess(false)
      .fail((message, error) => {
        throw error ?? new Error(message);
      })
      .command("merge", "", builder, handler);
    await expect(parser.parseAsync(["merge", "--id", "PS-1_A1", option])).rejects.toThrow();
    expect(mergeWorkspace).not.toHaveBeenCalled();
  });

  test("throws when outside a project folder", async () => {
    const handler = createHandler({ ...baseDeps, findProjectRoot: () => null });
    await expect(handler({ id: "PS-1_A1", _: [], $0: "" } as never)).rejects.toThrow("Not inside a pstdio project.");
  });

  test("throws when not in pstdio project", async () => {
    const handler = createHandler({ ...baseDeps, readConfig: () => null });
    await expect(handler({ id: "PS-1_A1", _: [], $0: "" } as never)).rejects.toThrow(
      "Not inside a pstdio project. Run 'pstdio projects create' first.",
    );
  });
});
