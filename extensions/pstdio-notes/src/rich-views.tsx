import type { ViewContribution } from "@pstdio/sdk/extensions";
import { l10n } from "@pstdio/sdk/extensions";
import { Action, renderView } from "@pstdio/sdk/extensions/components";
import { deleteNoteCommand, renameNoteCommand } from "./commands";
import { note } from "./resource-kinds";

const readOnly = {
  disabledWhen: { metadata: { writable: false } },
  disabledReason: l10n("resources.readOnly", "Notes are read-only."),
};

export const renderNote = <V extends ViewContribution>(source: V) =>
  renderView(source, (body) => (
    <>
      <Action
        subject="view"
        label={l10n("commands.create", "New note")}
        icon="plus"
        command={{ kind: "command", id: "notes.create" }}
      />
      <Action
        subject={note.ref}
        command={renameNoteCommand.ref}
        {...readOnly}
        label={l10n("tree.actions.renameNote", "Rename note")}
        icon="pencil"
      />

      <Action
        subject={note.ref}
        command={deleteNoteCommand.ref}
        {...readOnly}
        label={l10n("tree.actions.deleteNote", "Delete")}
        icon="trash"
      />
      {body}
    </>
  ));
