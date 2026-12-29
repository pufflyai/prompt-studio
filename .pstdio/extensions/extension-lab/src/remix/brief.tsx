import { defineView, l10n } from "@pstdio/sdk/extensions";
import { File, Include, Panel } from "@pstdio/sdk/extensions/components";
import { webview } from "../definition";
import { readExampleState, writeExampleState } from "../example-state";
import { examplesChanged } from "../state-events";

export const releaseNotesView = webview("remix-release-notes", "Release notes", ["commands.query"]);

/** The native Markdown editor on a stored string. It brings tables, diagrams, code and checklists with it. */
export const briefView = defineView({
  id: "remix-brief",
  title: l10n("views.remixBrief", "Brief"),
  icon: "file-text",
  body: {
    kind: "composed",
    render: () => (
      <>
        <File
          refreshEvents={[examplesChanged]}
          load={async (ctx) => ({
            fileName: "zipline-4.2.md",
            content: (await readExampleState(ctx.storage, "remix")).brief,
            editable: true,
          })}
          save={async (ctx, { content }) => {
            await writeExampleState(ctx.storage, "remix", [{ path: ["brief"], value: content }]);
            await ctx.events.emit(examplesChanged, { name: "remix" });
          }}
        />
        <Panel id="notes" side="right" defaultOpen>
          <Include view={releaseNotesView} />
        </Panel>
      </>
    ),
  },
});
