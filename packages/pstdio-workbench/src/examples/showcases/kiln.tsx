import { createWorkbench } from "pstdio-dashboard/workbench-source/model/index.ts";
import { KilnNav, KilnStatus } from "./kiln-chrome";
import { kilnPage } from "./kiln-data";
import { KilnInspector } from "./kiln-inspector";
import { KilnTimeline } from "./kiln-timeline";
import { KilnViewport } from "./kiln-viewport";
import { kilnTheme } from "./themes";

const homePage = kilnPage;
export const createKilnWorkbench = () => {
  const workbench = createWorkbench({
    defaultPage: homePage,
    initialSidePanelMode: "attached",
    defaultPanelOpenByRegionId: { secondary: true },
  });
  workbench.themes.register([kilnTheme]);
  workbench.modes.registerMode({
    id: "kiln",
    label: "Kiln",
    floatingPanels: "hidden",
    chrome: { nav: "kiln.nav", sidenav: false, activity: false, status: "kiln.status" },
    resourceKinds: ["kiln.object"],
    regionSettings: {
      side: { size: { defaultPx: 340, minPx: 300, maxPx: 440 }, collapsible: false, alwaysShowTabs: false },
      secondary: { size: { defaultPx: 188, minPx: 188, maxPx: 188 }, collapsible: false },
    },
    activate: () => undefined,
  });
  workbench.views.registerView({
    id: "kiln.nav",
    title: "Kiln project",
    body: { kind: "react", render: () => <KilnNav /> },
  });
  workbench.views.registerView({
    id: "kiln.viewport",
    title: "3D viewport",
    body: { kind: "react", render: (input) => <KilnViewport input={input} /> },
  });
  workbench.views.registerView({
    id: "kiln.inspector",
    title: "Scene and properties",
    body: { kind: "react", render: (input) => <KilnInspector input={input} /> },
  });
  workbench.views.registerView({
    id: "kiln.timeline",
    title: "Timeline",
    body: { kind: "react", render: (input) => <KilnTimeline workbench={input.workbench} /> },
  });
  workbench.views.registerView({
    id: "kiln.status",
    title: "Scene status",
    body: { kind: "react", render: (input) => <KilnStatus workbench={input.workbench} /> },
  });
  workbench.modePlacements.registerPlacement({
    id: "kiln.timeline",
    ref: { extensionId: "preview.showcases", kind: "placement", id: "kiln.timeline" },
    modeId: "kiln",
    region: "secondary",
    item: {
      kind: "view",
      presence: "fixed",
      view: {
        kind: "view",
        id: "kiln.timeline",
      },
    },
  });
  workbench.pages.registerPage({
    id: "kiln.home",
    ref: homePage,
    title: "Clay Study",
    path: "kiln/clay-study",
    params: { selection: { type: "string" } },
    modeId: "kiln",
    main: {
      kind: "view",
      presentation: "page",
      view: {
        kind: "view",
        id: "kiln.viewport",
      },
      cardinality: "one",
    },
    slots: [
      {
        id: "inspector",
        region: "side",
        item: { kind: "view", view: { kind: "view", id: "kiln.inspector" }, presence: "open" },
      },
    ],
  });
  workbench.pageLocations.switchProject("preview-kiln");
  workbench.pageLocations.navigate({ kind: "page", page: homePage });
  return workbench;
};
