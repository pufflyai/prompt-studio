import { l10n } from "@pstdio/sdk/extensions";
import { Action, defineComponentView, renderView } from "@pstdio/sdk/extensions/components";
import { filePresentation } from "./presentations";
import { createScribblePage } from "./scribble-commands";

const start = defineComponentView({
  id: "scribble-start",
  title: l10n("views.scribbleStart", "Scribble"),
  icon: "notebook-pen",
  presentation: filePresentation,
  source: {
    load: async () => ({
      emptyState: { title: "Choose a note", description: "Pick one in the sidebar, or write a new one." },
    }),
  },
});

/** Shown when no note is open, such as after deleting the open one. The sidebar lists the notes. */
export const scribbleStartView = renderView(start, (body) => (
  <>
    <Action subject="view" command={createScribblePage.ref} icon="file-plus" />
    {body}
  </>
));
