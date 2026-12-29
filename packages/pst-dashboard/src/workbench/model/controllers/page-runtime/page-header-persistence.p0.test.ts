import { expect, test } from "bun:test";
import { createDefaultWorkbenchLayout, type WorkbenchLayout } from "../../registries/layout/layout-types";
import { createWorkbenchLayoutCache } from "./workbench-layout-cache";

const context = { projectId: "one", modeId: "project", pageId: "empty" };

for (const canRemove of [true, false]) {
  test(`page header preferences reset independently with deletion ${canRemove}`, () => {
    const saved = new Map<string | undefined, WorkbenchLayout>();
    const cache = createWorkbenchLayoutCache({
      layoutPersistence: {
        getLayout: (scope) => saved.get(scope),
        setLayout: (layout, scope) => saved.set(scope, structuredClone(layout)),
        ...(canRemove ? { removeLayout: (scope?: string) => void saved.delete(scope) } : {}),
      },
    });
    const layout = createDefaultWorkbenchLayout();
    layout.regions.side.headerVisible = false;
    cache.savePageHeaders(context, layout);
    expect(cache.loadPageHeaders(context)?.regions.side.headerVisible).toBe(false);
    expect(
      cache.loadPageHeaders({ ...context, resource: { type: "session", id: "next" } })?.regions.side.headerVisible,
    ).toBe(false);
    expect(cache.loadPageHeaders({ ...context, projectId: "two" })).toBeUndefined();
    const other = { ...context, pageId: "other" };
    layout.regions.side.headerVisible = true;
    cache.savePageHeaders(other, layout);
    cache.savePageHeaders(context, createDefaultWorkbenchLayout());
    expect(cache.loadPageHeaders(context)?.regions.side.headerVisible).toBeUndefined();
    expect(cache.loadPageHeaders(other)?.regions.side.headerVisible).toBe(true);
    expect(
      [...saved.values()].every((snapshot) =>
        Object.values(snapshot.regions).every((region) => region.widgets.length === 0),
      ),
    ).toBe(true);
  });
}
