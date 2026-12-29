import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Action, Column, Kanban, Row, Spacer } from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { createZiplineIssue, newIssueFields } from "../zipline-commands";
import { editIssue, readIssues } from "../zipline-history";
import { issueResource, showIssue } from "../zipline-refs";
import { ziplineAttributes, ziplineStatuses } from "./zipline-attributes";
import { attributesOf } from "./zipline-issues";

export const ziplineBoardView = defineView({
  id: "zipline-board",
  title: l10n("views.zipline-board", "Release board"),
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
          displayProperties: ["id", "priority", "team", "assignee"],
        }}
        createRow={{
          command: createZiplineIssue.ref,
          columnParam: "status",
          params: newIssueFields,
          title: l10n("zipline.new", "New issue"),
        }}
        query={async (ctx) => ({
          rows: (await readIssues(ctx)).map((issue) => ({
            id: issue.id,
            title: issue.title,
            attributes: attributesOf(issue),
            resource: issueResource(issue, ctx),
          })),
        })}
        onAttributeChange={async (ctx, { rowId, attributeId, value }) => {
          const status = ziplineStatuses.find((item) => item === value);
          if (attributeId !== "status" || !status) throw new Error("Unknown issue status");
          await editIssue(ctx, rowId, { status });
        }}
        onRowActivate={(ctx, { row }) => row.resource && ctx.navigation.open(showIssue(row.resource))}
      >
        <Kanban.Toolbar>
          <Kanban.Filters />
          <Kanban.Views />
          <Spacer />
          <Action subject="view" variant="primary" command={createZiplineIssue.ref} icon="plus" />
        </Kanban.Toolbar>
        <Kanban.Content>
          <Kanban.Card>
            <Column>
              <Kanban.Heading />
              <Kanban.Title />
              <Row>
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
