import { defineResourceKind, l10n } from "@pstdio/sdk/extensions";
import { documentPaths } from "./mounts";

const readOnly = {
  disabledWhen: { metadata: { writable: false } },
  disabledReason: l10n("resources.readOnly", "Notes are read-only."),
};

export const note = defineResourceKind({
  id: "note",
  resolveMany: { kind: "command", id: "notes.resolve-many" },
  label: l10n("resources.note", "Note"),
  icon: "file-text",
  resolve: { kind: "command", id: "notes.resolve" },
  paths: documentPaths.map((prefix) => ({ prefix, resolve: { kind: "command", id: "notes.resolve-path" } })),
  actions: [
    {
      ...readOnly,
      command: { kind: "command", id: "notes.rename" },
      label: l10n("tree.actions.renameNote", "Rename note"),
      icon: "pencil",
    },
    {
      ...readOnly,
      command: { kind: "command", id: "notes.delete" },
      label: l10n("tree.actions.deleteNote", "Delete"),
      icon: "trash",
    },
  ],
});
