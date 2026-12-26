import { defineExtension, definePage, l10n, type ViewRef } from "@pstdio/sdk/extensions";
import { ziplineBacklogView } from "../apps/zipline-backlog-view";
import { ziplineBoardView } from "../apps/zipline-board-view";
import { openIssuePage, ziplineIssueView } from "../apps/zipline-issue-view";
import { renderZiplinePage } from "../apps/zipline-pages";
import { definePageExample, webview } from "../definition";
import { resolveIssue, resolveIssues } from "../remix/commands";
import { issueKind, ziplineIssueSlot, ziplinePages } from "../zipline-refs";

const insights = renderZiplinePage(webview("zipline-insights", "Insights", ["commands.query"]), "insights");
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
  chrome: { sidenav: false, activity: false, status: false },
  regionSettings: { side: { size: { defaultPx: 360, minPx: 280, maxPx: 520 } } },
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
  views: [ziplineBoardView, ziplineBacklogView, insights, ziplineIssueView],
  navigationItems: [example.navigation],
});
