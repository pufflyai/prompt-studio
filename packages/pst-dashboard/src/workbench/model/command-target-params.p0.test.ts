import { expect, test } from "bun:test";
import { createWorkbench } from "./workbench-core";

const setup = () => {
  const workbench = createWorkbench();
  const runs: unknown[] = [];
  workbench.commands.registerCommand(
    {
      id: "acme.create",
      label: "Create workspace",
      params: { type: { type: "text", required: true }, anchors: { type: "json", resolvedFrom: "resource" } },
    },
    { execute: (args) => runs.push(args) },
  );
  const open = (params: Record<string, unknown>) =>
    workbench.navigation.openTarget({ kind: "command", commandId: "acme.create", args: params });
  return { workbench, runs, open };
};

test("a target that leaves out a required value opens the command's form", async () => {
  const { workbench, runs, open } = setup();
  await open({ anchors: ["ticket"] });
  expect(runs).toEqual([]);
  expect(workbench.commandPalette.getParamsRequest()).toMatchObject({
    label: "Create workspace",
    submitLabel: "Create workspace",
    args: { anchors: ["ticket"] },
  });
  workbench.dispose();
});

test("a target with every required value runs the command", async () => {
  const { workbench, runs, open } = setup();
  await open({ type: "worktree" });
  expect(runs).toEqual([{ type: "worktree" }]);
  expect(workbench.commandPalette.getParamsRequest()).toBeNull();
  workbench.dispose();
});
