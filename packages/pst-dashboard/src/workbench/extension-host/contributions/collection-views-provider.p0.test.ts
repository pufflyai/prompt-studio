import { expect, test } from "bun:test";
import { createWorkbench } from "../../model";
import { registerWorkbenchExtensionDataTableRenderers } from "./data-table-renderer-contributions";
import { registerWorkbenchExtensionKanbanRenderers } from "./kanban-renderer-contributions";

test("only collections with an extension-owned saved-view kind subscribe to remote settings", () => {
  const workbench = createWorkbench();
  const context = { projectId: "demo", workbench, executeCommand: async () => [] };
  const subscribed: string[] = [];
  const adapter = {
    createViewsProvider(record: { id: string }) {
      subscribed.push(record.id);
      return { getSnapshot: () => undefined, subscribe: () => () => {} };
    },
  };
  const collection = (id: string) => ({ id, title: id, extensionId: "demo.tasks", queryHandlerId: `${id}.query` });
  const views = { kind: "shared-views" };
  registerWorkbenchExtensionDataTableRenderers(
    context,
    [collection("table"), { ...collection("shared-table"), views }],
    adapter,
  );
  registerWorkbenchExtensionKanbanRenderers(
    context,
    [
      collection("board"),
      { ...collection("list"), kind: "resourceList" },
      { ...collection("shared-board"), views },
      { ...collection("shared-list"), kind: "resourceList", views },
    ],
    adapter,
  );
  expect(subscribed).toEqual(["shared-table", "shared-board", "shared-list"]);
});
