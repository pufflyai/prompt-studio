import { defineNavigationItem, definePage, workbenchModes } from "@pstdio/sdk/extensions";
import { renderAnalysis, renderRuns, renderSettings, renderThread, renderThreads } from "./rich-views";
import { channelResource, runResource, settingsSection, threadResource } from "./store";
import { digestView } from "./views/digest";
import { radarTabTarget, runsView } from "./views/navigation";
import { settingsMenu } from "./views/settings-menu";
import { settingsView } from "./views/settings-view";
import { threadsBoard } from "./views/threads-board";
import { analysisView, threadSummaryView, threadView } from "./views/webviews";

// One page owns the four peer tabs.
const radarPage = definePage({
  id: "radar",
  title: "Social radar",
  icon: "radar",
  path: "social-radar",
  mode: workbenchModes.project,
  main: { kind: "panels" },
  slots: [
    { id: "radar", region: "main", order: 1, item: { kind: "view", view: analysisView.ref, presence: "open" } },
    { id: "threads", region: "main", order: 2, item: { kind: "view", view: threadsBoard.ref, presence: "open" } },
    { id: "runs", region: "main", order: 3, item: { kind: "view", view: runsView.ref, presence: "open" } },
    {
      id: "settings",
      region: "main",
      order: 4,
      tab: { query: () => ({ label: "Settings" }) },
      item: {
        kind: "binding",
        binding: { kinds: [settingsSection.ref, channelResource.ref], view: settingsView.ref, cardinality: "one" },
      },
    },
  ],
});
const threadsPage = definePage({
  id: "threads",
  title: "Threads",
  icon: "list",
  path: "social-radar/threads",
  mode: workbenchModes.project,
  parent: radarPage.ref,
  main: { kind: "view", view: threadsBoard.ref, cardinality: "one" },
  slots: [],
});
const threadPage = definePage({
  id: "thread",
  title: "Thread",
  path: "social-radar/thread",
  mode: workbenchModes.project,
  parent: threadsPage.ref,
  resource: { kinds: [threadResource.ref] },
  main: { kind: "view", view: threadView.ref, cardinality: "one" },
  slots: [],
});
const runPage = definePage({
  id: "run",
  title: "Run",
  path: "social-radar/run",
  mode: workbenchModes.project,
  parent: radarPage.ref,
  resource: { kinds: [runResource.ref] },
  main: { kind: "view", view: digestView.ref, cardinality: "one" },
  slots: [],
});

const settingsPage = definePage({
  id: "settings",
  title: "Settings",
  icon: "settings",
  path: "social-radar/settings",
  mode: workbenchModes.project,
  parent: radarPage.ref,
  resource: { kinds: [settingsSection.ref, channelResource.ref] },
  main: { kind: "view", view: settingsView.ref, cardinality: "one" },
  slots: [],
});

export const pages = [radarPage, threadsPage, threadPage, runPage, settingsPage];
export const views = [
  renderAnalysis(analysisView),
  renderThreads(threadsBoard),
  renderThread(threadView, threadSummaryView.ref),
  threadSummaryView,
  digestView,
  renderSettings(settingsView, settingsMenu.ref),
  settingsMenu,
  renderRuns(runsView),
];
export const navigationItems = [
  defineNavigationItem({
    id: "radar",
    owner: workbenchModes.project,
    slot: "content",
    group: "Tools",
    label: "Social radar",
    icon: "radar",
    action: radarTabTarget("radar"),
  }),
];
