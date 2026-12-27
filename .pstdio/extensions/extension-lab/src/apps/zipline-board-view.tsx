import { l10n } from "@pstdio/sdk/extensions";
import {
  Action,
  Column,
  composeView,
  defineComponentView,
  Filters,
  Row,
  renderView,
  Spacer,
  Views,
} from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { createZiplineIssue } from "../zipline-commands";
import { editIssue, readIssues } from "../zipline-history";
import { issueResource, openIssuePanel } from "../zipline-refs";
import { ziplineAttributes, ziplineStatuses } from "./zipline-attributes";
import { attributesOf } from "./zipline-issues";

const board = defineComponentView({
  id: "zipline-board",
  title: l10n("views.zipline-board", "Release board"),
  icon: "columns-3",
  presentation: composeView(
    "kanban",
    ({ toolbar, content, dialog }) => (
      <>
        {toolbar}
        {content}
        {dialog}
      </>
    ),
    ({ heading, title, properties }) => (
      <Column>
        {heading}
        {title}
        <Row>{properties}</Row>
      </Column>
    ),
  ),
  source: {
    views: { kind: "view" },
    refreshEvents: [examplesChanged],
    attributes: ziplineAttributes,
    defaultSettings: {
      viewMode: "board",
      columnGrouping: "status",
      rowGrouping: "none",
      displayProperties: ["id", "priority", "team", "assignee"],
    },
    createRow: { command: createZiplineIssue.ref, columnParam: "status", title: l10n("zipline.new", "New issue") },
    query: async (ctx) => ({
      rows: (await readIssues(ctx)).map((issue) => ({
        id: issue.id,
        title: issue.title,
        attributes: attributesOf(issue),
        resource: issueResource(issue, ctx),
      })),
    }),
    async onAttributeChange(ctx, { rowId, attributeId, value }) {
      const status = ziplineStatuses.find((item) => item === value);
      if (attributeId !== "status" || !status) throw new Error("Unknown issue status");
      await editIssue(ctx, rowId, { status });
    },
    async onRowActivate(ctx, { row }) {
      if (row.resource) await ctx.navigation.open(openIssuePanel("board", row.resource));
    },
  },
});

export const ziplineBoardView = renderView(board, (body) => (
  <>
    <Filters />
    <Views />
    <Spacer />
    <Action subject="view" variant="primary" command={createZiplineIssue.ref} icon="plus" />
    {body}
  </>
));
