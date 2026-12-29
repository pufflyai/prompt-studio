import { defineCommand, defineView, l10n, params } from "@pstdio/sdk/extensions";
import { Action, Controls } from "@pstdio/sdk/extensions/components";
import { advanceIssue, findIssue } from "../remix/commands";
import { issueControls, issuePatch } from "../remix/issue-controls";
import { openIssue } from "../remix/refs";
import { examplesChanged } from "../state-events";
import { editIssue } from "../zipline-history";
import { issueResource } from "../zipline-refs";

/** Remix has a whole page for an issue, with its document and Activity. Both apps share the resource. */
export const openIssuePage = defineCommand({
  id: "zipline.issues.open",
  title: l10n("commands.zipline.open", "Open full page"),
  params: { ziplineIssueId: params.text({ required: true, resolvedFrom: "resource" }) },
  async run(ctx, { ziplineIssueId: id }) {
    const issue = await findIssue(ctx, id);
    if (!issue) throw new Error(`Unknown issue: ${id}`);
    await ctx.navigation.open(openIssue(issueResource(issue, ctx)));
  },
});

export const ziplineIssueView = defineView({
  id: "zipline-issue",
  title: l10n("views.zipline-issue", "Issue"),
  icon: "circle-dot",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Action
          subject="view"
          command={advanceIssue.ref}
          icon="arrow-right"
          disabledWhen={{ metadata: { done: true } }}
          disabledReason={l10n("zipline.alreadyDone", "This issue is already done.")}
        />
        <Action subject="view" command={openIssuePage.ref} icon="maximize-2" />
        <Controls
          refreshEvents={[examplesChanged]}
          query={async (ctx, { renderer }) => {
            const id = renderer.resource?.id;
            const [issue, properties] = await Promise.all([findIssue(ctx, id), issueControls(ctx, id)]);
            if (!issue) return properties;
            return {
              params: [
                {
                  id: "title",
                  type: "text",
                  name: "Title",
                  defaultValue: issue.title,
                  singleLine: false,
                  rows: 2,
                  hideLabel: true,
                },
                {
                  id: "summary",
                  type: "text",
                  name: "Add a description",
                  defaultValue: issue.summary,
                  singleLine: false,
                  rows: 5,
                  hideLabel: true,
                },
                ...(properties.params ?? []),
              ],
              values: { title: issue.title, summary: issue.summary, ...properties.values },
            };
          }}
          onValueChange={async (ctx, { renderer, controlId, value }) => {
            const id = renderer.resource?.id;
            if (!id) throw new Error("Open an issue to change it");
            // A title cannot be empty, so clearing the field keeps the last one.
            if (controlId === "title" && !String(value).trim()) return;
            const isText = controlId === "title" || controlId === "summary";
            await editIssue(ctx, id, isText ? { [controlId]: String(value) } : issuePatch(controlId, value));
          }}
        >
          <Controls.Notice />
          <Controls.Fields />
          <Controls.Actions />
          <Controls.Footer />
        </Controls>
      </>
    ),
  },
});
