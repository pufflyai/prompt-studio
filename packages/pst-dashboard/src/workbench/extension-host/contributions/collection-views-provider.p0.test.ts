import { expect, test } from "bun:test";
import { createWorkbench } from "../../model";
import { registerWorkbenchExtensionContributions } from "../host/workbench-extension-host";
import { emptyWorkbenchExtensionMetadata } from "./extension-contributions";

const savedViewSubscriptions = (requiresSavedViewKind?: boolean) => {
  const workbench = createWorkbench();
  const subscribed: string[] = [];
  const adapter = {
    createViewsProvider(record: { id: string }) {
      subscribed.push(record.id);
      return { getSnapshot: () => undefined, subscribe: () => () => {} };
    },
  };
  const views = (["dataTable", "kanban", "resourceList"] as const).flatMap((kind) =>
    [kind, `shared-${kind}`].map((id) => ({
      id,
      localId: id,
      title: id,
      extensionId: "demo.tasks",
      body: { kind, queryHandlerId: `${id}.query`, views: kind === id ? undefined : { kind: "shared-views" } },
    })),
  );
  const registration = registerWorkbenchExtensionContributions({
    projectId: "demo",
    workbench,
    executeCommand: async () => [],
    metadata: { ...emptyWorkbenchExtensionMetadata, views, requiresSavedViewKind },
    dataTableAdapter: adapter,
    kanbanAdapter: adapter,
  });
  registration.dispose();
  return subscribed.sort();
};

test("native views on the default host retain shared settings without a saved-view kind", () => {
  expect(savedViewSubscriptions()).toEqual([
    "dataTable",
    "kanban",
    "resourceList",
    "shared-dataTable",
    "shared-kanban",
    "shared-resourceList",
  ]);
});

test("Records only subscribes collections with an extension-owned saved-view kind", () => {
  expect(savedViewSubscriptions(true)).toEqual(["shared-dataTable", "shared-kanban", "shared-resourceList"]);
});
