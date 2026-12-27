import { l10n } from "@pstdio/sdk/extensions";
import {
  Action,
  composeView,
  defineComponentView,
  Filters,
  renderView,
  Spacer,
  Views,
} from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { createZiplineIssue } from "../zipline-commands";
import { readIssues } from "../zipline-history";
import { issueResource, openIssuePanel } from "../zipline-refs";
import { ziplineAttributes } from "./zipline-attributes";
import { attributesOf } from "./zipline-issues";

/** The same issues and attributes as the board, as one dense list grouped by milestone. */
const backlog = defineComponentView({
  id: "zipline-backlog",
  title: l10n("views.zipline-backlog", "Backlog"),
  icon: "list",
  presentation: composeView("resourceList", ({ toolbar, content, dialog }) => (
    <>
      {toolbar}
      {content}
      {dialog}
    </>
  )),
  source: {
    views: { kind: "view" },
    refreshEvents: [examplesChanged],
    emptyTitle: l10n("zipline.backlogEmpty", "Everything is done"),
    attributes: ziplineAttributes.map((attribute) =>
      attribute.id === "id"
        ? { ...attribute, display: { kind: "text" as const, position: "lead" as const, width: 64 } }
        : attribute,
    ),
    defaultSettings: {
      columnGrouping: "milestone",
      displayProperties: ["id", "status", "priority", "team", "assignee", "due"],
    },
    createRow: { command: createZiplineIssue.ref, title: l10n("zipline.new", "New issue") },
    query: async (ctx) => ({
      rows: (await readIssues(ctx))
        .filter((issue) => issue.status !== "Done")
        .map((issue) => ({
          id: issue.id,
          title: issue.title,
          attributes: attributesOf(issue),
          resource: issueResource(issue, ctx),
        })),
    }),
    async onRowActivate(ctx, { row }) {
      if (row.resource) await ctx.navigation.open(openIssuePanel("backlog", row.resource));
    },
  },
});

export const ziplineBacklogView = renderView(backlog, (body) => (
  <>
    <Filters />
    <Views />
    <Spacer />
    <Action subject="view" variant="primary" command={createZiplineIssue.ref} icon="plus" />
    {body}
  </>
));
