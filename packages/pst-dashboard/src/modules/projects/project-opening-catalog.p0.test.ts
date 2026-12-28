import { expect, test } from "bun:test";
import { getRuntimeCollections } from "@/lib/sync/collections";
import {
  projectCompositionChangedEventId,
  publishExtensionEvent,
  publishExtensionEventReset,
} from "@/shared/extensions/extension-webview-broadcast";
import { createWorkbench } from "@/workbench/public/index";
import { createExtensionsModule } from "../extensions/module";
import { emptyAppearance, flushMicrotasks, metadataWithResourceExtension } from "../extensions/module-test-fixtures";
import { createProjectsModule } from "./module";

test("opening a saved URL reads the extension catalog once across the initial snapshot", async () => {
  await getRuntimeCollections().dispose();
  const owner = getRuntimeCollections();
  const workbench = createWorkbench();
  const calls: string[] = [];
  const refreshed = Promise.withResolvers<void>();
  workbench.registerModule(
    createExtensionsModule({
      loadMetadata: async (id) => {
        calls.push(id);
        if (calls.length === 2) refreshed.resolve();
        return metadataWithResourceExtension;
      },
      loadAppearance: async () => emptyAppearance,
    }),
  );
  workbench.registerModule(createProjectsModule({ initialProjectId: "first" }));
  try {
    owner.getWriter("projects")!.truncateAndWrite([{ id: "first", name: "First" }]);
    owner.getWriter("installed_extension_sources")!.truncateAndWrite([{ id: "one", extension_id: "test.tool" }]);
    expect(workbench.context.get("dashboard.project.id")).toBeUndefined();
    publishExtensionEventReset({}, owner);
    publishExtensionEvent({ id: projectCompositionChangedEventId }, owner);
    owner.markInitialCollectionsSyncComplete();
    await flushMicrotasks();
    expect(workbench.context.get("dashboard.project.id")).toBe("first");
    expect(calls).toEqual(["first"]);
    publishExtensionEventReset({}, owner);
    publishExtensionEvent({ id: projectCompositionChangedEventId }, owner);
    await refreshed.promise;
    expect(calls).toEqual(["first", "first"]);
  } finally {
    await workbench.dispose();
    await owner.dispose();
  }
});
