import { defineArtifactMount, l10n } from "@pstdio/sdk/extensions";

export const documents = defineArtifactMount({
  id: "documents",
  path: "documents",
  label: l10n("mounts.documents", "Notes"),
  // Agents edit note files with their own tools; the host reports those edits as artifactChanged(documents).
  watch: true,
});

// The SDK does not expose a mount's workspace path. Extension files live under the full extension ID.
export const documentsPath = `.pstdio/extension-storage/pstdio.notes/${documents.path}/`;

export const documentPaths = [documentsPath, `.pstdio/extension-storage/pstdio.pstdio-notes/${documents.path}/`];
