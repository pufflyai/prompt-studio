import type { ResourceAnchor, ResourceRef } from "pstdio-api-contracts/extension-kernel";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { withSqliteFile } from "./file-operations";
import type { LocalResourceLinks } from "./local-resource-links";
import { enrichLocalResource, withLocalResourceViews } from "./resource-views";
import { createLocalWorkspaceQuery } from "./workspace-query";
import { createLocalWorkspaceOperations } from "./workspaces-local";

export const createSqliteWorkspacesAppService = (db: SqliteDbClient, links: LocalResourceLinks) => {
  const raw = createLocalWorkspaceOperations(db);
  const service = withLocalResourceViews("workspace", links, {
    ...raw,
    query: createLocalWorkspaceQuery(db, links.relatedLocalIds),
  });
  const create = async <T extends Parameters<typeof raw.create>[0] | Parameters<typeof raw.createStandalone>[0]>(
    input: T,
    run: (value: T & { id: string }) => ReturnType<typeof raw.create>,
    beforeInsert?: (row: { id: string; project_id: string | null }) => Promise<void>,
  ) => {
    const id = input.id ?? crypto.randomUUID();
    await beforeInsert?.({ id, project_id: input.project_id });
    const anchors = "anchors" in input ? input.anchors : undefined;
    if (anchors?.length)
      await links.add({ type: "workspace", id, projectId: input.project_id, extensionId: "pstdio" }, anchors);
    return enrichLocalResource("workspace", links, run({ ...input, id }));
  };
  const mutateAnchors = async (id: string, refs: ResourceAnchor[] | ResourceRef[], operation: "add" | "remove") => {
    const current = raw.get(id);
    if (!current) return null;
    const resource = { type: "workspace", id, projectId: current.project_id, extensionId: "pstdio" };
    const changes =
      operation === "add" ? await links.add(resource, refs as ResourceAnchor[]) : await links.remove(resource, refs);
    return changes.length ? { record: await service.get(id), changes } : null;
  };
  return {
    ...service,
    create: (input: Parameters<typeof raw.create>[0], beforeInsert?: Parameters<typeof create>[2]) =>
      create(input, raw.create, beforeInsert),
    createStandalone: (
      input: Parameters<typeof raw.createStandalone>[0],
      beforeInsert?: Parameters<typeof create>[2],
    ) => create(input, raw.createStandalone, beforeInsert),
    get: (id: string, options: { includeIncomingAnchors?: boolean } = {}) =>
      enrichLocalResource("workspace", links, raw.get(id), { includeIncoming: options.includeIncomingAnchors }),
    listForProviderReconciliation: (projectId: string, options: { includeIncomingAnchors?: boolean } = {}) =>
      enrichLocalResource("workspace", links, raw.listForProviderReconciliation(projectId), {
        includeIncoming: options.includeIncomingAnchors,
      }),
    setStartupLogFileId: (id: string, fileId: string) =>
      withSqliteFile(db, fileId, () => service.setStartupLogFileId(id, fileId)),
    addAnchors: (id: string, refs: ResourceAnchor[]) => mutateAnchors(id, refs, "add"),
    removeAnchors: (id: string, refs: ResourceRef[]) => mutateAnchors(id, refs, "remove"),
  };
};
