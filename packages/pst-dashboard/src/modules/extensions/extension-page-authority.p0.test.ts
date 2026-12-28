import { expect, test } from "bun:test";
import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { createScopedQueryClient } from "@pstdio/sdk/extensions";
import { selectDashboardProject } from "@/shared/app/project-context";
import { createWorkbench } from "@/workbench/public/index";
import { createBootstrapModule } from "../bootstrap";
import { createExtensionsModule } from "./module";
import { emptyAppearance, flushMicrotasks, metadata, metadataWithResourceExtension } from "./module-test-fixtures";

for (const outcome of ["available", "removed", "navigate", "resource", "switch", "logout"] as const) {
  test(`a direct extension URL with no fallback survives initial account discovery only if still available and selected (${outcome})`, async () => {
    const projectId = "cloud";
    const queries = createScopedQueryClient({
      runtimeId: crypto.randomUUID(),
      accountId: outcome === "switch" || outcome === "logout" ? "first" : "local",
      extensionId: "pstdio",
    });
    const fresh = Promise.withResolvers<WorkbenchExtensionMetadata>();
    let reads = 0;
    const resource = outcome === "resource" || outcome === "switch" || outcome === "logout";
    let url = resource
      ? "/projects/cloud/extensions/acme.issue-tracker/issue?resource=pstdio%3A%2F%2Fextension-resource%2Fissue%2F123"
      : "/projects/cloud/extensions/pstdio.extension-lab/lab";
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
        go: () => false,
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
    const source = resource ? metadataWithResourceExtension : metadata;
    const single: WorkbenchExtensionMetadata = {
      ...source,
      pages: source.pages.map((page) => ({ ...page, main: { ...page.main, presentation: "page" as const } })),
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
      const id = resource ? "acme.issue-tracker.view.issueFiles" : metadata.views[0]!.id;
      expect(w.pages.getContent()?.viewId).toBe(id);
      queries.setAuthority({ accountId: outcome === "logout" ? "local" : "signed-in" });
      await flushMicrotasks();
      expect(w.views.getView(id)).toBeUndefined();
      expect(w.pages.getContent()).toBeUndefined();
      if (outcome === "navigate") expect(w.pageLocations.navigate({ kind: "page", page: other }).ok).toBe(true);
      fresh.resolve(outcome === "removed" ? { ...single, pages: [], navigationItems: [] } : single);
      await flushMicrotasks();
      await flushMicrotasks();
      if (outcome === "available") expect(w.pages.getContent()?.viewId).toBe(id);
      else if (outcome === "resource") {
        expect(w.pages.getContent()?.viewId).toBe(id);
        expect(w.pages.store.getState().location?.resource?.id).toBe("123");
      } else if (outcome === "navigate") expect(w.pages.store.getState().activePageId).toBe("other");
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
