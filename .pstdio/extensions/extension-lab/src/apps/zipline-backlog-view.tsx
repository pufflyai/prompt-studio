import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Action, List, Spacer } from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { createZiplineIssue, newIssueFields } from "../zipline-commands";
import { readIssues } from "../zipline-history";
import { issueResource, showIssue } from "../zipline-refs";
import { ziplineAttributes } from "./zipline-attributes";
import { attributesOf } from "./zipline-issues";

/** The same issues and attributes as the board, as one dense list grouped by milestone. */
export const ziplineBacklogView = defineView({
  id: "zipline-backlog",
  title: l10n("views.zipline-backlog", "Backlog"),
  icon: "list",
  body: {
    kind: "composed",
    render: () => (
      <List
        refreshEvents={[examplesChanged]}
        emptyTitle={l10n("zipline.backlogEmpty", "Everything is done")}
        attributes={ziplineAttributes.map((attribute) =>
          attribute.id === "id"
            ? { ...attribute, display: { kind: "text" as const, position: "lead" as const, width: 64 } }
            : attribute,
        )}
        defaultSettings={{
          columnGrouping: "milestone",
          displayProperties: ["id", "status", "priority", "team", "assignee", "due"],
        }}
        createRow={{
          command: createZiplineIssue.ref,
          params: newIssueFields,
          title: l10n("zipline.new", "New issue"),
        }}
        query={async (ctx) => ({
          rows: (await readIssues(ctx))
            .filter((issue) => issue.status !== "Done")
            .map((issue) => ({
              id: issue.id,
              title: issue.title,
              attributes: attributesOf(issue),
              resource: issueResource(issue, ctx),
            })),
        })}
        onRowActivate={(ctx, { row }) => row.resource && ctx.navigation.open(showIssue(row.resource))}
      >
        <List.Toolbar>
          <List.Filters />
          <List.Views />
          <Spacer />
          <Action subject="view" variant="primary" command={createZiplineIssue.ref} icon="plus" />
        </List.Toolbar>
        <List.Content />
        <List.Dialog />
      </List>
    ),
  },
});
