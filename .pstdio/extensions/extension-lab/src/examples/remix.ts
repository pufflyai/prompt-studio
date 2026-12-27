import {
  defineExtension,
  defineMode,
  defineNavigationItem,
  definePage,
  l10n,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { remixCommands } from "../remix/commands";
import { remixNavigationView } from "../remix/navigation";
import { remixPanels, remixViews } from "../remix/pages";
import { remixPages } from "../remix/refs";
import { issueKind } from "../zipline-refs";

const mode = defineMode({
  id: "remix",
  label: l10n("modes.remix", "Remix"),
  icon: "blend",
  regions: ["main"],
  chrome: { sidenav: remixNavigationView.ref, activity: false, status: false },
  regionSettings: {
    sidenav: { size: { defaultPx: 200, minPx: 150, maxPx: 300 }, canClose: false },
  },
  singleHeader: true,
});
const overview = definePage({
  id: remixPages.overview.id,
  title: l10n("pages.remix", "Remix"),
  icon: "blend",
  path: "remix",
  mode: mode.ref,
  main: { kind: "view", view: remixViews.overview.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const board = definePage({
  id: remixPages.board.id,
  title: l10n("pages.remixBoard", "Board"),
  icon: "columns-3",
  path: "remix/board",
  mode: mode.ref,
  parent: overview.ref,
  main: { kind: "view", view: remixViews.board.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const plan = definePage({
  id: remixPages.plan.id,
  title: l10n("pages.remixPlan", "Plan"),
  icon: "git-fork",
  path: "remix/plan",
  mode: mode.ref,
  parent: overview.ref,
  main: { kind: "view", view: remixViews.plan.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const brief = definePage({
  id: remixPages.brief.id,
  title: l10n("pages.remixBrief", "Brief"),
  icon: "file-text",
  path: "remix/brief",
  mode: mode.ref,
  parent: overview.ref,
  main: { kind: "view", view: remixViews.brief.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const issue = definePage({
  id: remixPages.issue.id,
  title: l10n("pages.remixIssue", "Issue"),
  icon: "circle-dot",
  path: "remix/issue",
  mode: mode.ref,
  parent: board.ref,
  resource: { kinds: [issueKind] },
  // Only the page that owns an issue's document shows its Activity, so Zipline's board stays a board.
  document: { metadataKey: "document" },
  main: { kind: "view", view: remixViews.issue.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

export default defineExtension({
  commands: Object.values(remixCommands),
  views: [remixNavigationView, ...Object.values(remixViews), ...remixPanels],
  modes: [mode],
  pages: [overview, board, plan, brief, issue],
  navigationItems: [
    defineNavigationItem({
      id: "remix",
      label: l10n("navigation.remix", "Remix"),
      icon: "blend",
      owner: workbenchModes.project,
      group: "Examples",
      slot: "content",
      action: { kind: "page", page: overview.ref },
    }),
  ],
});
