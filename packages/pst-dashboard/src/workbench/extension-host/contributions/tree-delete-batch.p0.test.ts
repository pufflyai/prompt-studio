import { expect, test } from "bun:test";
import type { CommandExecuteRequest } from "@pstdio/sdk/api";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { registerWorkbenchExtensionTreeRenderers } from "./tree-renderer-contributions";
import { metadata, treeId } from "./tree-renderer-contributions.fixture";

const command = {
  id: "pstdio.lab.command.delete",
  extensionId: "pstdio.lab",
  title: "Delete entry",
  mutating: true,
  confirmation: { kind: "delete" as const, subjectParam: "path", confirmedParam: "confirmed" },
};

test("several rows are deleted after one question, and a retry continues with the rows that are left", async () => {
  const workbench = createWorkbench();
  const deleted: unknown[] = [];
  let locked = true;
  workbench.registerModule({
    id: "test.tree-delete",
    activate: (context) =>
      registerWorkbenchExtensionTreeRenderers({
        executeCommand: (id: string, body: CommandExecuteRequest) => {
          if (id !== command.id)
            return [
              {
                id: "files",
                nodes: [
                  {
                    id: "a",
                    label: "a",
                    contextMenuActions: [
                      { id: "delete", command: { kind: "command", id: "delete" }, params: { path: "a" } },
                    ],
                  },
                ],
              },
            ];
          if (body.params?.path === "b" && locked)
            return { outcome: { status: "error", ok: false, code: "failed", reason: "Permission denied" } };
          expect(body.params?.confirmed).toBe(true);
          deleted.push(body.params?.path);
          return { outcome: { status: "success", ok: true } };
        },
        metadata: { ...metadata, commands: [command] },
        projectId: "project-1",
        workbench: context,
      }),
  });
  const [section] = await getWorkbenchRenderers(workbench).getBody(treeId);
  const action = section!.nodes[0]!.contextMenuActions![0]!;
  const rows = ["a", "b", "c"].map((path) => ({ path }));
  const dialog = () => workbench.commandPalette.store.getState().confirmation;

  const cancelled = action.batchDelete!.run(rows);
  expect(dialog()?.label).toBe("Delete 3 items");
  expect(dialog()?.description).toContain("a, b, c");
  dialog()!.resolve(false);
  await cancelled;
  expect(deleted).toEqual([]);

  const accepted = action.batchDelete!.run(rows);
  const asked = dialog()!;
  await expect(asked.onConfirm!()).rejects.toThrow("Permission denied");
  expect(deleted).toEqual(["a"]);
  locked = false;
  await asked.onConfirm!();
  asked.resolve(true);
  await accepted;
  expect(deleted).toEqual(["a", "b", "c"]);
  await workbench.dispose();
});
