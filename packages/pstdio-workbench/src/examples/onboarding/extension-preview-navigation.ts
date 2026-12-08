import type { WorkbenchCore } from "pstdio-dashboard/workbench-source/model/index.ts";
import { createLevelNavigation } from "pstdio-dashboard/workbench-source/model/index.ts";

// The dashboard supplies this host navigation UI when an extension is installed.
export const registerPreviewNavigation = (workbench: WorkbenchCore) => {
  const id = "preview.navigation";
  const navigation = createLevelNavigation(workbench);
  workbench.views.registerView({
    id,
    title: "Learn",
    body: {
      kind: "tree",
      defaultExpandedSectionIds: navigation.getDefaultExpandedSectionIds(),
      getReadKey: () => navigation.getReadKey(),
      getGroupScope: navigation.getGroupScope,
      getHeader: (context) => navigation.getSections("header", context.signal, context.onProgress),
      getBody: (context) => navigation.getSections("content", context.signal, context.onProgress),
      getFooter: (context) => navigation.getSections("footer", context.signal, context.onProgress),
      getChildren: (node, context) => workbench.navigationTrees.getChildren(node, context),
    },
  });
  // Opening a level page changes which owners fill the tree.
  workbench.pages.store.subscribeSelector(
    (state) => state.location,
    () => workbench.views.refreshView(id),
  );
  workbench.shellPlacements.registerPlacement({
    id,
    item: { kind: "view", view: { kind: "view", id }, presence: "fixed" },
    region: "sidenav",
  });
};
