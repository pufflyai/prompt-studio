import { expect, test } from "bun:test";
import { createWorkbench } from "../../workbench-core";

test("Main never shows a tab strip, whatever its mode declares", () => {
  const w = createWorkbench();
  w.modes.registerMode({
    id: "project",
    activate() {},
    regionSettings: { main: { showHeader: true, acceptsTabs: true, alwaysShowTabs: true } },
  });
  w.views.registerView({ id: "content", title: "Content", body: { kind: "react", render: () => null } });
  const page = { kind: "page", extensionId: "test", id: "record" } as const;
  w.pages.registerPage({
    id: page.id,
    ref: page,
    title: "Record",
    path: "record",
    modeId: "project",
    view: { kind: "view", id: "content" },
  });
  w.pageLocations.setProject("project-1");
  w.pageLocations.navigate({ kind: "page", page });
  expect(w.shell.getPanelPolicy("main")).toMatchObject({ acceptsTabs: false, showHeader: false });
});
