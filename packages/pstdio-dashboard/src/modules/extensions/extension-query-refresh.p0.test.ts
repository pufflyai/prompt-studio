import { expect, test } from "bun:test";
import { QueryObserver } from "@tanstack/react-query";
import { getDashboardQueryClient } from "@/lib/query-client";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { selectDashboardProject } from "@/shared/app/project-context";
import { subscribeToExtensionEventFeed } from "@/shared/extensions/extension-webview-broadcast";
import { emptyDashboardExtensionMetadata } from "@/shared/extensions/workbench-extension-contributions";
import { createWorkbench } from "@/workbench/public/index";
import { createExtensionsModule } from "./module";
import { emptyAppearance, flushMicrotasks } from "./module-test-fixtures";

for (const table of ["extension_instances", "installed_extension_sources"] as const) {
  test(`refreshes observed harness availability after ${table} changes without an open settings panel`, async () => {
    const projectId = `query-refresh-${table}`;
    const owner = getRuntimeCollections();
    const queryClient = getDashboardQueryClient(owner);
    const queryKey = ["agents-info", projectId];
    let available = ["example.remote.harness.helper"];
    queryClient.setQueryData(queryKey, available);
    const observer = new QueryObserver(queryClient, {
      queryKey,
      queryFn: async () => available,
      staleTime: Number.POSITIVE_INFINITY,
    });
    const events: string[] = [];
    const stop = subscribeToExtensionEventFeed((event) => {
      if (event.id === "view.extensions.changed" && event.projectId === projectId) events.push(event.id);
    }, owner);
    const unsubscribe = observer.subscribe(() => undefined);
    const workbench = createWorkbench();
    selectDashboardProject(workbench, { id: projectId, name: "Query refresh" });
    const extensions = workbench.registerModule(
      createExtensionsModule({
        loadAppearance: async () => emptyAppearance,
        loadMetadata: async () => emptyDashboardExtensionMetadata,
      }),
    );
    owner.getCollection(table);
    const writer = owner.getWriter(table)!;
    try {
      await flushMicrotasks();
      events.length = 0;
      available = [];
      writer.upsert({ id: projectId });
      await flushMicrotasks();
      await flushMicrotasks();
      expect(events.length).toBeGreaterThan(0);
      expect(observer.getCurrentResult().data).toEqual([]);
      available = ["example.remote.harness.helper"];
      writer.upsert({ id: projectId, enabled: true });
      await flushMicrotasks();
      await flushMicrotasks();
      expect(observer.getCurrentResult().data).toEqual(available);
    } finally {
      stop();
      extensions.dispose();
      unsubscribe();
      observer.destroy();
      queryClient.removeQueries({ queryKey });
      writer.remove(projectId);
    }
  });

  test(`refreshes an extension's environment access after ${table} changes`, async () => {
    const projectId = `environment-refresh-${table}`;
    const owner = getRuntimeCollections();
    const queryClient = getDashboardQueryClient(owner);
    const queryKey = ["extension-process-environment", projectId, "acme.agent"];
    let sourceIdentity = "source-1";
    const observer = new QueryObserver(queryClient, {
      queryKey,
      queryFn: async () => ({ sourceIdentity }),
      staleTime: Number.POSITIVE_INFINITY,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    const workbench = createWorkbench();
    selectDashboardProject(workbench, { id: projectId, name: "Environment refresh" });
    const extensions = workbench.registerModule(
      createExtensionsModule({
        loadAppearance: async () => emptyAppearance,
        loadMetadata: async () => emptyDashboardExtensionMetadata,
      }),
    );
    owner.getCollection(table);
    const writer = owner.getWriter(table)!;
    try {
      await flushMicrotasks();
      expect(observer.getCurrentResult().data).toEqual({ sourceIdentity: "source-1" });
      sourceIdentity = "source-2";
      writer.upsert({ id: projectId });
      await flushMicrotasks();
      await flushMicrotasks();
      expect(observer.getCurrentResult().data).toEqual({ sourceIdentity: "source-2" });
    } finally {
      extensions.dispose();
      unsubscribe();
      observer.destroy();
      queryClient.removeQueries({ queryKey });
      writer.remove(projectId);
    }
  });
}
