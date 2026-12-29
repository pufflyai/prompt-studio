import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Action, File } from "@pstdio/sdk/extensions/components";
import { createScribblePage } from "./scribble-commands";

/** Shown when no note is open, such as after deleting the open one. The sidebar lists the notes. */
export const scribbleStartView = defineView({
  id: "scribble-start",
  title: l10n("views.scribbleStart", "Scribble"),
  icon: "notebook-pen",
  body: {
    kind: "composed",
    render: () => (
      <>
        <File
          load={async () => ({
            emptyState: { title: "Choose a note", description: "Pick one in the sidebar, or write a new one." },
          })}
        />
        <Action subject="view" command={createScribblePage.ref} icon="file-plus" />
      </>
    ),
  },
});
