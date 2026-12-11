import type { ResourceAnchor, ResourceRef } from "pstdio-api-contracts/extension-kernel";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { withSqliteFile } from "./file-operations";
import type { LocalResourceLinks } from "./local-resource-links";
import { enrichLocalResource, withLocalResourceViews } from "./resource-views";
import { createLocalSessionQuery } from "./session-query";
import { createLocalSessionOperations } from "./sessions-local";

export const createSqliteSessionsAppService = (db: SqliteDbClient, links: LocalResourceLinks) => {
  const raw = createLocalSessionOperations(db);
  const service = withLocalResourceViews("session", links, {
    ...raw,
    query: createLocalSessionQuery(db, links.relatedLocalIds),
  });
  const create = async <T extends Parameters<typeof raw.create>[0]>(
    input: T,
    run: (value: T & { id: string }) => ReturnType<typeof raw.create>,
    beforeInsert?: (row: { id: string; project_id: string | null }) => Promise<void>,
  ) => {
    const id = input.id ?? crypto.randomUUID();
    await beforeInsert?.({ id, project_id: input.project_id });
    // Only the item side of a link persists; a missing local target is permitted by the approved model.
    if (input.anchors?.length)
      await links.add({ type: "session", id, projectId: input.project_id, extensionId: "pstdio" }, input.anchors);
    const { anchors, ...local } = input;
    return enrichLocalResource("session", links, run({ ...local, id } as T & { id: string }));
  };
  const mutateAnchors = async (id: string, refs: ResourceAnchor[] | ResourceRef[], operation: "add" | "remove") => {
    const current = raw.get(id);
    if (!current) return null;
    if (!current.project_id) throw new Error("Projectless sessions have no records resource links");
    const resource = { type: "session", id, projectId: current.project_id, extensionId: "pstdio" };
    const changes =
      operation === "add" ? await links.add(resource, refs as ResourceAnchor[]) : await links.remove(resource, refs);
    return changes.length ? { record: await service.get(id), changes } : null;
  };
  return {
    ...service,
    get: (id: string, options: { includeIncomingAnchors?: boolean } = {}) =>
      enrichLocalResource("session", links, raw.get(id), { includeIncoming: options.includeIncomingAnchors }),
    create: (input: Parameters<typeof raw.create>[0], beforeInsert?: Parameters<typeof create>[2]) =>
      create(input, raw.create, beforeInsert),
    createQueuedWithEntry: (
      input: Parameters<typeof raw.createQueuedWithEntry>[0],
      beforeInsert?: Parameters<typeof create>[2],
    ) => create(input, raw.createQueuedWithEntry, beforeInsert),
    update: (id: string, input: Parameters<typeof raw.update>[1]) => {
      if (typeof input.session_file_id === "string")
        return withSqliteFile(db, input.session_file_id, () => service.update(id, input));
      return service.update(id, input);
    },
    importHistorical: (input: Parameters<typeof raw.importHistorical>[0]) => {
      const id = input.record.session_file_id;
      return id ? withSqliteFile(db, id, () => service.importHistorical(input)) : service.importHistorical(input);
    },
    addAnchors: (id: string, refs: ResourceAnchor[]) => mutateAnchors(id, refs, "add"),
    removeAnchors: (id: string, refs: ResourceRef[]) => mutateAnchors(id, refs, "remove"),
  };
};
