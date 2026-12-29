import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Controls, File, Include, Panel } from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { editIssue } from "../zipline-history";
import { findIssue } from "./commands";
import { issueControls, issuePatch } from "./issue-controls";

const refreshEvents = [examplesChanged];

/** The document: its first heading is the title and the rest is the description. */
export const issueView = defineView({
  id: "remix-issue",
  title: l10n("views.remixIssue", "Issue"),
  icon: "circle-dot",
  body: {
    kind: "composed",
    render: () => (
      <>
        <File
          refreshEvents={refreshEvents}
          load={async (ctx, { renderer }) => {
            const issue = await findIssue(ctx, renderer.resource?.id);
            if (!issue) return { emptyState: { title: "This issue no longer exists" } };
            return { fileName: `${issue.id}.md`, content: `# ${issue.title}\n\n${issue.summary}`, editable: true };
          }}
          save={async (ctx, { renderer, content }) => {
            const issue = await findIssue(ctx, renderer.resource?.id);
            if (!issue) throw new Error("This issue no longer exists");
            const heading = /^# (.+)\n*/.exec(content);
            await editIssue(ctx, issue.id, {
              title: heading?.[1]?.trim() || issue.title,
              summary: content.slice(heading?.[0].length ?? 0),
            });
          }}
        />
        <Panel id="properties" side="right" defaultOpen>
          <Include view={propertiesView} />
        </Panel>
      </>
    ),
  },
});

export const propertiesView = defineView({
  id: "remix-properties",
  title: l10n("views.remixProperties", "Properties"),
  icon: "sliders-horizontal",
  body: {
    kind: "composed",
    render: () => (
      <Controls
        refreshEvents={refreshEvents}
        query={(ctx, { renderer }) => issueControls(ctx, renderer.resource?.id)}
        onValueChange={async (ctx, { renderer, controlId, value }) => {
          const id = renderer.resource?.id;
          if (!id) throw new Error("Open an issue to change its properties");
          await editIssue(ctx, id, issuePatch(controlId, value));
        }}
      >
        <Controls.Notice />
        <Controls.Fields />
        <Controls.Actions />
        <Controls.Footer />
      </Controls>
    ),
  },
});
