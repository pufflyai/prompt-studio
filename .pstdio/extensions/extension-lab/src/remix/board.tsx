import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Action, Column, Kanban, Row, Spacer } from "@pstdio/sdk/extensions/components";
import { ziplineAttributes, ziplineStatuses } from "../apps/zipline-attributes";
import { attributesOf } from "../apps/zipline-issues";
import { examplesChanged } from "../state-events";
import { createZiplineIssue, newIssueFields } from "../zipline-commands";
import { editIssue, readIssues } from "../zipline-history";
import { issueResource } from "../zipline-refs";
import { openIssue } from "./refs";

/** The title leads each card. The ID moves down beside the details, where people look for it less often. */
export const boardView = defineView({
  id: "remix-board",
  title: l10n("views.remixBoard", "Board"),
  icon: "columns-3",
  body: {
    kind: "composed",
    render: () => (
      <Kanban
        refreshEvents={[examplesChanged]}
        attributes={ziplineAttributes}
        defaultSettings={{
          viewMode: "board",
          columnGrouping: "status",
          rowGrouping: "none",
          displayProperties: ["id", "priority", "assignee"],
        }}
        createRow={{
          command: createZiplineIssue.ref,
          columnParam: "status",
          params: newIssueFields,
          title: l10n("remix.newIssue", "New issue"),
        }}
        query={async (ctx) => ({
          rows: (await readIssues(ctx)).map((issue) => {
            const resource = issueResource(issue, ctx);
            return {
              id: issue.id,
              title: issue.title,
              attributes: attributesOf(issue),
              resource,
              target: openIssue(resource),
            };
          }),
        })}
        onAttributeChange={async (ctx, { rowId, attributeId, value }) => {
          const status = ziplineStatuses.find((item) => item === value);
          if (attributeId !== "status" || !status) throw new Error("Unknown issue status");
          await editIssue(ctx, rowId, { status });
        }}
      >
        {/* Filters, saved views and the page's main action share one row. */}
        <Kanban.Toolbar>
          <Kanban.Filters />
          <Kanban.Views />
          <Spacer />
          <Action subject="view" variant="primary" command={createZiplineIssue.ref} icon="plus" />
        </Kanban.Toolbar>
        <Kanban.Content>
          <Kanban.Card>
            <Column>
              <Kanban.Title />
              <Row>
                <Kanban.Heading />
                <Kanban.Properties />
              </Row>
            </Column>
          </Kanban.Card>
        </Kanban.Content>
        <Kanban.Dialog />
      </Kanban>
    ),
  },
});
