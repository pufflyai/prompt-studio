import { defineExtension, definePage, l10n, type ViewRef } from "@pstdio/sdk/extensions";
import { ziplineBacklogView } from "../apps/zipline-backlog-view";
import { ziplineBoardView } from "../apps/zipline-board-view";
import { openIssuePage, ziplineIssueView } from "../apps/zipline-issue-view";
import { ziplineNavigationView } from "../apps/zipline-navigation-view";
import { definePageExample, webview } from "../definition";
import { resolveIssue, resolveIssues } from "../remix/commands";
import { issueKind, ziplineIssueSlot, ziplinePages } from "../zipline-refs";

const insights = webview("zipline-insights", "Insights", ["commands.query"]);
const issueSlot = {
  id: ziplineIssueSlot,
  region: "side",
  item: { kind: "binding", binding: { kinds: [issueKind], view: ziplineIssueView.ref, cardinality: "one" } },
} as const;
const example = definePageExample({
  name: "zipline",
  label: "Zipline",
  icon: "Columns3",
  primary: ziplineBoardView.ref,
  regions: ["main", "side"],
  chrome: { sidenav: ziplineNavigationView.ref, activity: false, status: false },
  regionSettings: {
    sidenav: { size: { defaultPx: 200, minPx: 150, maxPx: 300 }, canClose: false },
    side: { size: { defaultPx: 360, minPx: 280, maxPx: 520 } },
  },
  slots: [issueSlot],
});
const page = (id: "backlog" | "insights", title: string, icon: string, view: ViewRef) =>
  definePage({
    id: ziplinePages[id].id,
    title: l10n(`pages.zipline-${id}`, title),
    icon,
    parent: example.page.ref,
    path: `zipline/${id}`,
    mode: example.mode.ref,
    main: { kind: "view", view, cardinality: "one", presentation: "page" },
    slots: [issueSlot],
  });

export default defineExtension({
  commands: [openIssuePage],
  modes: [example.mode],
  themes: [example.theme],
  resourceKinds: [
    {
      ...example.resourceKind,
      // Comments and changes on an issue live in the platform's own Activity, which Remix shows.
      activity: { comments: true, changes: true, outcomes: true },
      resolve: resolveIssue.ref,
      resolveMany: resolveIssues.ref,
    },
  ],
  pages: [
    example.page,
    page("backlog", "Backlog", "list", ziplineBacklogView.ref),
    page("insights", "Insights", "chart-no-axes-column", insights.ref),
  ],
  views: [ziplineNavigationView, ziplineBoardView, ziplineBacklogView, insights, ziplineIssueView],
  navigationItems: [example.navigation],
});
