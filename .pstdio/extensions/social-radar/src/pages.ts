import { defineNavigationItem, defineNavigationTree, definePage, workbenchModes } from "@pstdio/sdk/extensions";
import { channelResource, runResource, settingsSection, threadResource } from "./store";
import { digestView } from "./views/digest";
import { radarTree } from "./views/navigation";
import { settingsMenu } from "./views/settings-menu";
import { settingsView } from "./views/settings-view";
import { threadsBoard } from "./views/threads-board";
import { analysisView, threadSummaryView, threadView } from "./views/webviews";

// One page owns the Sidenav level. Its rows open the other pages.
const radarPage = definePage({
  id: "radar",
  title: "Social radar",
  icon: "radar",
  path: "social-radar",
  mode: workbenchModes.project,
  view: analysisView.ref,
});
const threadsPage = definePage({
  id: "threads",
  title: "Threads",
  icon: "list",
  path: "social-radar/threads",
  mode: workbenchModes.project,
  parent: radarPage.ref,
  view: threadsBoard.ref,
});
const threadPage = definePage({
  id: "thread",
  title: "Thread",
  path: "social-radar/thread",
  mode: workbenchModes.project,
  parent: threadsPage.ref,
  resource: { kinds: [threadResource.ref] },
  view: threadView.ref,
});
const runPage = definePage({
  id: "run",
  title: "Run",
  path: "social-radar/run",
  mode: workbenchModes.project,
  parent: radarPage.ref,
  resource: { kinds: [runResource.ref] },
  view: digestView.ref,
});

const settingsPage = definePage({
  id: "settings",
  title: "Settings",
  icon: "settings",
  path: "social-radar/settings",
  mode: workbenchModes.project,
  parent: radarPage.ref,
  view: settingsView.ref,
});
const settingsPartPage = definePage({
  id: "settings-part",
  title: "Settings",
  path: "social-radar/settings/part",
  mode: workbenchModes.project,
  parent: settingsPage.ref,
  resource: { kinds: [settingsSection.ref, channelResource.ref] },
  view: settingsView.ref,
  reuseViewForResources: true,
});

export const pages = [radarPage, threadsPage, threadPage, runPage, settingsPage, settingsPartPage];
export const views = [
  analysisView,
  threadsBoard,
  threadView,
  threadSummaryView,
  digestView,
  settingsView,
  settingsMenu,
  radarTree,
];
export const navigationItems = [
  defineNavigationItem({
    id: "radar",
    owner: workbenchModes.project,
    slot: "content",
    group: "Tools",
    label: "Social radar",
    icon: "radar",
    action: { kind: "page", page: radarPage.ref },
  }),
];
export const navigationTrees = [
  defineNavigationTree({
    id: "radar",
    owner: radarPage.ref,
    slot: "content",
    view: radarTree.ref,
    resourceScope: "project",
  }),
];
