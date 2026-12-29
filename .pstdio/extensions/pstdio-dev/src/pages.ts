import {
  defineNavigationTree,
  definePage,
  defineStatusBarItem,
  defineView,
  l10n,
  packageAsset,
  workbenchModes,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { hasFeatureFlags } from "./feature-flags/definitions";
import { insightsPage, sessionsTable } from "./insights/view";
import { treePresentation } from "./presentations";
import { renderRuns } from "./rich-views";

// Keep the original contribution IDs so saved status bar positions and tour targets still work.
const devTools = defineView({
  id: "feature-flags",
  title: l10n("devTools.title", "Dev tools"),
  icon: "wrench",
  body: { kind: "webview", entry: packageAsset("./feature-flags/indicator.tsx", import.meta.url) },
});
const flagControls = defineView({
  id: "feature-flag-controls",
  title: devTools.title,
  icon: devTools.icon,
  body: {
    kind: "webview",
    entry: packageAsset("./feature-flags/main.tsx", import.meta.url),
    capabilities: ["commands.execute"],
  },
});
export const statusBarItems = hasFeatureFlags
  ? [
      defineStatusBarItem({
        id: "feature-flags",
        view: devTools.ref,
        popover: flagControls.ref,
        slot: workbenchSlots.statusBarTrailing,
      }),
    ]
  : [];

const trends = defineView({
  id: "trends",
  title: "Trends",
  icon: "chart-line",
  body: {
    kind: "webview",
    entry: packageAsset("./trends/main.tsx", import.meta.url),
    capabilities: ["commands.execute", "navigation.open"],
  },
});
const compare = defineView({
  id: "compare",
  title: "Compare",
  icon: "git-compare",
  body: {
    kind: "webview",
    entry: packageAsset("./compare/main.tsx", import.meta.url),
    capabilities: ["commands.execute", "navigation.open"],
  },
});
const runs = defineView({
  id: "runs",
  title: "Runs",
  icon: "play",
  body: {
    kind: "webview",
    entry: packageAsset("./runs/main.tsx", import.meta.url),
    capabilities: ["commands.execute", "navigation.open"],
  },
});
const runOptions = defineView({
  id: "run-options",
  title: l10n("views.newRun", "New run"),
  icon: "play",
  body: {
    kind: "webview",
    entry: packageAsset("./runs/options-main.tsx", import.meta.url),
    capabilities: ["commands.execute"],
  },
});
const health = defineView({
  id: "release-health",
  title: "Release health",
  icon: "chart-line",
  body: {
    kind: "webview",
    entry: packageAsset("./releases/main.tsx", import.meta.url),
    capabilities: ["commands.execute", "navigation.open"],
  },
});
const visualReviews = defineView({
  id: "visual-reviews",
  title: "Visual reviews",
  icon: "images",
  body: {
    kind: "webview",
    entry: packageAsset("./visual-reviews/main.tsx", import.meta.url),
    capabilities: ["commands.execute", "navigation.open"],
  },
});
const startup = defineView({
  id: "startup-timeline",
  title: "Startup timeline",
  icon: "timer",
  body: {
    kind: "webview",
    entry: packageAsset("./startup/main.tsx", import.meta.url),
    capabilities: ["commands.execute"],
  },
});
const storage = defineView({
  id: "storage-report",
  title: "Storage",
  icon: "hard-drive",
  body: {
    kind: "webview",
    entry: packageAsset("./storage/main.tsx", import.meta.url),
    capabilities: ["commands.execute"],
  },
});
const performancePage = definePage({
  id: "performance",
  title: "Performance",
  icon: "gauge",
  path: "performance",
  mode: workbenchModes.project,
  main: { kind: "view", view: trends.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const comparePage = definePage({
  id: "compare",
  title: "Compare",
  icon: compare.icon,
  path: "compare",
  mode: workbenchModes.project,
  parent: performancePage.ref,
  main: { kind: "view", view: compare.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const runsPage = definePage({
  id: "runs",
  title: "Runs",
  icon: runs.icon,
  path: "runs",
  mode: workbenchModes.project,
  parent: performancePage.ref,
  main: { kind: "view", view: runs.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const performanceTree = defineComponentView({
  id: "performance-navigation",
  title: l10n("navigation.performance", "Performance"),
  presentation: treePresentation,
  source: {
    body: async (): Promise<import("@pstdio/sdk/extensions").TreeViewSection[]> => [
      {
        id: "performance",
        collapsible: false,
        nodes: [
          {
            id: "performance",
            label: l10n("navigation.performance", "Performance"),
            icon: "gauge",
            collapsible: true,
            children: [
              {
                id: "trends",
                label: trends.title,
                icon: trends.icon,
                target: { kind: "page", page: performancePage.ref },
              },
              {
                id: "compare",
                label: compare.title,
                icon: compare.icon,
                target: { kind: "page", page: comparePage.ref },
              },
              { id: "runs", label: runs.title, icon: runs.icon, target: { kind: "page", page: runsPage.ref } },
            ],
          },
          {
            id: "release-health",
            label: health.title,
            icon: health.icon,
            target: { kind: "page", page: healthPage.ref },
          },
          {
            id: "visual-reviews",
            label: visualReviews.title,
            icon: visualReviews.icon,
            target: { kind: "page", page: visualReviewsPage.ref },
          },
          {
            id: "session-insights",
            label: l10n("insights.navigation.label", "Session insights"),
            icon: sessionsTable.icon,
            target: { kind: "page", page: insightsPage.ref },
          },
          {
            id: "diagnostics",
            label: l10n("navigation.diagnostics", "Diagnostics"),
            icon: "stethoscope",
            collapsible: true,
            children: [
              {
                id: "startup-timeline",
                label: startup.title,
                icon: startup.icon,
                target: { kind: "page", page: startupPage.ref },
              },
              {
                id: "storage-report",
                label: storage.title,
                icon: storage.icon,
                target: { kind: "page", page: storagePage.ref },
              },
            ],
          },
        ],
      },
    ],
  },
});
const healthPage = definePage({
  id: "release-health",
  title: health.title,
  icon: health.icon,
  path: "release-health",
  mode: workbenchModes.project,
  main: { kind: "view", view: health.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const visualReviewsPage = definePage({
  id: "visual-reviews",
  title: visualReviews.title,
  icon: visualReviews.icon,
  path: "visual-reviews",
  mode: workbenchModes.project,
  main: { kind: "view", view: visualReviews.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const startupPage = definePage({
  id: "startup-timeline",
  title: startup.title,
  icon: startup.icon,
  path: "startup-timeline",
  mode: workbenchModes.project,
  main: { kind: "view", view: startup.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const storagePage = definePage({
  id: "storage-report",
  title: storage.title,
  icon: storage.icon,
  path: "storage-report",
  mode: workbenchModes.project,
  main: { kind: "view", view: storage.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export const pages = [
  performancePage,
  comparePage,
  runsPage,
  healthPage,
  visualReviewsPage,
  startupPage,
  storagePage,
  insightsPage,
];
export const views = (openInVscode: import("@pstdio/sdk/extensions").CommandRef) => [
  devTools,
  flagControls,
  trends,
  compare,
  renderRuns(runs, runOptions.ref, openInVscode),
  runOptions,
  performanceTree,
  health,
  visualReviews,
  startup,
  storage,
  sessionsTable,
];
export const navigationTrees = [
  defineNavigationTree({
    id: "performance",
    owner: workbenchModes.project,
    slot: "content",
    view: performanceTree.ref,
    resourceScope: "project",
  }),
];
