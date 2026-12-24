import { expect, test } from "bun:test";
import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { createScopedQueryClient } from "@pstdio/sdk/extensions";
import { selectDashboardProject } from "@/shared/app/project-context";
import { createWorkbench } from "@/workbench/public/index";
import { createBootstrapModule } from "../bootstrap";
import { createExtensionsModule } from "./module";
import { emptyAppearance, flushMicrotasks, metadata } from "./module-test-fixtures";

for (const outcome of ["available", "removed", "navigate"] as const) {
  test(`a direct extension URL with no fallback survives initial account discovery only if still available and selected (${outcome})`, async () => {
    const projectId = "cloud";
    const queries = createScopedQueryClient({
      runtimeId: crypto.randomUUID(),
      accountId: "local",
      extensionId: "pstdio",
    });
    const fresh = Promise.withResolvers<WorkbenchExtensionMetadata>();
    let reads = 0;
    let url = "/projects/cloud/extensions/pstdio.extension-lab/lab";
    const w = createWorkbench({
      pageLocationBrowser: {
        current: () => ({ url }),
        push: (entry) => {
          url = entry.url;
        },
        replace: (entry) => {
          url = entry.url;
        },
        onPopState: () => ({ dispose() {} }),
        back() {},
        forward() {},
      },
    });
    w.modes.registerMode({ id: "project", activate() {} });
    const other = { kind: "page", id: "other", extensionId: "example" } as const;
    w.pages.registerPage({
      id: "other",
      ref: other,
      path: "other",
      modeId: "project",
      main: { kind: "panels" },
      slots: [],
    });
    selectDashboardProject(w, { id: projectId, name: "Cloud" });
    const single: WorkbenchExtensionMetadata = {
      ...metadata,
      pages: metadata.pages.map((page) => ({ ...page, main: { ...page.main, presentation: "page" as const } })),
    };
    const extensions = w.registerModule(
      createExtensionsModule({
        queries,
        loadAppearance: async () => emptyAppearance,
        loadMetadata: () => (++reads === 1 ? Promise.resolve(single) : fresh.promise),
      }),
    );
    const bootstrap = w.registerModule(createBootstrapModule());
    try {
      await flushMicrotasks();
      await flushMicrotasks();
      const id = metadata.views[0]!.id;
      expect(w.pages.getContent()?.viewId).toBe(id);
      queries.setAuthority({ accountId: "signed-in" });
      await flushMicrotasks();
      expect(w.views.getView(id)).toBeUndefined();
      expect(w.pages.getContent()).toBeUndefined();
      if (outcome === "navigate") expect(w.pageLocations.navigate({ kind: "page", page: other }).ok).toBe(true);
      fresh.resolve(outcome === "removed" ? { ...single, pages: [], navigationItems: [] } : single);
      await flushMicrotasks();
      await flushMicrotasks();
      if (outcome === "available") expect(w.pages.getContent()?.viewId).toBe(id);
      else if (outcome === "navigate") expect(w.pages.store.getState().activePageId).toBe("other");
      else expect(w.pages.getContent()).toBeUndefined();
    } finally {
      fresh.resolve(single);
      bootstrap.dispose();
      extensions.dispose();
      queries.dispose();
      await w.dispose();
    }
  });
}
