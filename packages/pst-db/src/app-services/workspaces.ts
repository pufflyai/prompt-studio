import type { ResourceAnchor, ResourceRef } from "pst-api-contracts/extension-kernel";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { withSqliteFile } from "./file-operations";
import type { LocalResourceCleanupHandlers, LocalResourceLinks } from "./local-resource-links";
import { admitLocalSource, createLocalSourceMutations } from "./local-source-admission";
import { createSqliteResourceCleanup } from "./resource-cleanup";
import { enrichLocalResource, withLocalResourceViews } from "./resource-views";
import { withWorkspaceOperation } from "./session-operations";
import { createLocalWorkspaceQuery } from "./workspace-query";
import { createLocalWorkspaceOperations } from "./workspaces-local";

export const createSqliteWorkspacesAppService = (
  db: SqliteDbClient,
  links: LocalResourceLinks,
  handlers: LocalResourceCleanupHandlers,
) => {
  const raw = createLocalWorkspaceOperations(db);
  const cleanup = createSqliteResourceCleanup(db, links, handlers);
  const service = withLocalResourceViews(
    "workspace",
    links,
    { ...raw, query: createLocalWorkspaceQuery(db, links.relatedLocalIds) },
    createLocalSourceMutations({
      db,
      kind: "workspace",
      links,
      get: raw.get,
      custom: [
        "create",
        "createStandalone",
        "createDefault",
        "softDelete",
        "setStartupLogFileId",
        "updateProviderOperationProjection",
      ],
    }),
  );
  const create = async <T extends Parameters<typeof raw.create>[0] | Parameters<typeof raw.createStandalone>[0]>(
    input: T,
    run: (value: T & { id: string }) => ReturnType<typeof raw.create>,
    beforeInsert?: (row: { id: string; project_id: string | null }) => Promise<void>,
  ) => {
    const id = input.id ?? crypto.randomUUID();
    return withWorkspaceOperation(db, id, async () => {
      if (raw.get(id)) return run({ ...input, id });
      await cleanup.beforeCreate("workspace", id);
      return admitLocalSource(
        links,
        "workspace",
        { id, project_id: input.project_id },
        async () => {
          await beforeInsert?.({ id, project_id: input.project_id });
          const anchors = "anchors" in input ? input.anchors : undefined;
          if (anchors?.length)
            await links.add({ type: "workspace", id, projectId: input.project_id, extensionId: "pstdio" }, anchors);
          return enrichLocalResource("workspace", links, run({ ...input, id }));
        },
        { create: true },
      );
    });
  };
  // Check under the same lock as deletion. A late provider result loses its
  // conditional update without trying to reopen the deleted history source.
  const withActiveWorkspace = <T>(id: string, run: (row: NonNullable<ReturnType<typeof raw.get>>) => Promise<T>) =>
    withWorkspaceOperation(db, id, async () => {
      const current = raw.get(id);
      if (!current || current.deleted_at !== null) return null;
      return admitLocalSource(links, "workspace", current, () => run(current));
    });
  const mutateAnchors = (id: string, refs: ResourceAnchor[] | ResourceRef[], operation: "add" | "remove") =>
    withActiveWorkspace(id, async (current) => {
      const resource = { type: "workspace", id, projectId: current.project_id, extensionId: "pstdio" };
      const changes =
        operation === "add" ? await links.add(resource, refs as ResourceAnchor[]) : await links.remove(resource, refs);
      return changes.length ? { record: await service.get(id), changes } : null;
    });
  return {
    ...service,
    updateProviderOperationProjection: (
      id: string,
      input: Parameters<typeof raw.updateProviderOperationProjection>[1],
    ) => withActiveWorkspace(id, () => service.updateProviderOperationProjection(id, input)),
    recoverResourceRemovals: cleanup.drain,
    softDelete: (id: string, options?: Parameters<typeof raw.softDelete>[1]) =>
      withActiveWorkspace(id, async () => {
        const deleted = raw.softDelete(id, options);
        if (!deleted) return null;
        const { workspace } = deleted;
        const changes = await cleanup.afterRemove({ kind: "workspace", id, projectId: workspace.project_id });
        return { workspace, changes };
      }),
    create: (input: Parameters<typeof raw.create>[0], beforeInsert?: Parameters<typeof create>[2]) =>
      create(input, raw.create, beforeInsert),
    createStandalone: (
      input: Parameters<typeof raw.createStandalone>[0],
      beforeInsert?: Parameters<typeof create>[2],
    ) => create(input, raw.createStandalone, beforeInsert),
    createDefault: (input: Parameters<typeof raw.createDefault>[0]) => {
      const id = input.id ?? crypto.randomUUID();
      return withWorkspaceOperation(db, id, async () => {
        await cleanup.beforeCreate("workspace", id);
        return admitLocalSource(links, "workspace", { ...input, id }, () => service.createDefault({ ...input, id }), {
          create: true,
        });
      });
    },
    get: (id: string, options: { includeIncomingAnchors?: boolean } = {}) =>
      enrichLocalResource("workspace", links, raw.get(id), { includeIncoming: options.includeIncomingAnchors }),
    listForProviderReconciliation: (projectId: string, options: { includeIncomingAnchors?: boolean } = {}) =>
      enrichLocalResource("workspace", links, raw.listForProviderReconciliation(projectId), {
        includeIncoming: options.includeIncomingAnchors,
      }),
    setStartupLogFileId: (id: string, fileId: string) =>
      withWorkspaceOperation(db, id, () =>
        withSqliteFile(db, fileId, async () => {
          const source = raw.get(id);
          const attach = () => service.setStartupLogFileId(id, fileId);
          return source ? admitLocalSource(links, "workspace", source, attach) : attach();
        }),
      ),
    addAnchors: (id: string, refs: ResourceAnchor[]) => mutateAnchors(id, refs, "add"),
    removeAnchors: (id: string, refs: ResourceRef[]) => mutateAnchors(id, refs, "remove"),
  };
};
