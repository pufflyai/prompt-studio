import { projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";

export const cleanupLegacyWorkspaceStatus = async ({ records }: ExtensionStorageApi) => {
  for (const kind of ["workspace-status-definitions", "workspace-status-values"]) {
    for (;;) {
      const page = await records.query({ kind, limit: 100 });
      if (!page.rows.length) break;
      const result = await records.commit({
        operationId: records.ids.create(),
        conditional: true,
        observed: page.at,
        edits: page.rows.map(({ id }) => ({ kind, id, delete: true as const })),
      });
      if (result.state === "refused") throw new Error("Workspace status changed during cleanup");
    }
  }
  const marker = await records.get(projectRecordId(records.projectId, "workspace-status-definitions-initialized"));
  if (!marker) return;
  const result = await records.commit({
    operationId: records.ids.create(),
    conditional: true,
    observed: marker.at,
    edits: [{ id: marker.id, kind: marker.kind, delete: true }],
  });
  if (result.state === "refused") throw new Error("Workspace status marker changed during cleanup");
};
