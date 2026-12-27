import { defineResourceKind, l10n } from "@pstdio/sdk/extensions";
import { documentPaths } from "./mounts";

export const note = defineResourceKind({
  id: "note",
  resolveMany: { kind: "command", id: "notes.resolve-many" },
  label: l10n("resources.note", "Note"),
  icon: "file-text",
  resolve: { kind: "command", id: "notes.resolve" },
  paths: documentPaths.map((prefix) => ({ prefix, resolve: { kind: "command", id: "notes.resolve-path" } })),
});
