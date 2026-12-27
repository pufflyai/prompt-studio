import { l10n } from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { readExampleState, writeExampleState } from "../example-state";
import { filePresentation } from "../presentations";
import { examplesChanged } from "../state-events";

/** The native Markdown editor on a stored string. It brings tables, diagrams, code and checklists with it. */
export const briefView = defineComponentView({
  id: "remix-brief",
  title: l10n("views.remixBrief", "Brief"),
  icon: "file-text",
  presentation: filePresentation,
  source: {
    refreshEvents: [examplesChanged],
    load: async (ctx) => ({
      fileName: "zipline-4.2.md",
      content: (await readExampleState(ctx.storage, "remix")).brief,
      editable: true,
    }),
    async save(ctx, { content }) {
      await writeExampleState(ctx.storage, "remix", [{ path: ["brief"], value: content }]);
      await ctx.events.emit(examplesChanged, { name: "remix" });
    },
  },
});
