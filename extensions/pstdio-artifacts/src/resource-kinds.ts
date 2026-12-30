import { defineResourceKind, l10n } from "@pstdio/sdk/extensions";
import { sitePaths } from "./mounts";

export const artifact = defineResourceKind({
  id: "artifact",
  label: l10n("resources.artifact", "Artifact"),
  icon: "file-code",
  resolve: { kind: "command", id: "resolve-resource" },
  resolveMany: { kind: "command", id: "resolve-resources" },
  actions: [
    {
      command: { kind: "command", id: "rename-resource" },
      label: l10n("reader.rename", "Rename artifact…"),
      icon: "pencil",
    },
    {
      command: { kind: "command", id: "delete-resource" },
      label: l10n("reader.delete", "Delete artifact…"),
      icon: "trash",
    },
  ],
  paths: sitePaths.map((prefix) => ({ prefix, resolve: { kind: "command", id: "resolve-path" } })),
});
