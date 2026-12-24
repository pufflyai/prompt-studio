import { l10n } from "@pstdio/sdk/extensions";
import { Action, composeSurface, ResourceActions } from "@pstdio/sdk/extensions/components";
import { deleteNoteCommand, renameNoteCommand } from "./commands";
import { note } from "./resource-kinds";

const readOnly = {
  disabledWhen: { metadata: { writable: false } },
  disabledReason: l10n("resources.readOnly", "Notes are read-only."),
};

export const surface = composeSurface(
  <ResourceActions resource={note.ref} id="actions" placement="context-menu" access="owner">
    <Action
      command={deleteNoteCommand.ref}
      {...readOnly}
      label={l10n("tree.actions.deleteNote", "Delete")}
      icon="trash"
    />
    <Action
      command={renameNoteCommand.ref}
      {...readOnly}
      placement="first"
      label={l10n("tree.actions.renameNote", "Rename note")}
      icon="pencil"
    />
  </ResourceActions>,
);
