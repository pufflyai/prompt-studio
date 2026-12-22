import type { ResourceAnchor, ResourceRef } from "pst-api-contracts/extension-kernel";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { withSqliteFile } from "./file-operations";
import type { LocalResourceCleanupHandlers, LocalResourceLinks } from "./local-resource-links";
import { admitLocalSource, createLocalSourceMutations } from "./local-source-admission";
import { createSqliteResourceCleanup } from "./resource-cleanup";
import { enrichLocalResource, withLocalResourceViews } from "./resource-views";
import type { SessionExitWriter } from "./session-events";
import { withSessionOperation } from "./session-operations";
import { createLocalSessionQuery } from "./session-query";
import { createSqliteSessionRemoval, createSqliteSessionRemovalOwner } from "./session-removal";
import { createLocalSessionOperations } from "./sessions-local";
import type { SubmissionCheck } from "./submissions";

export const createSqliteSessionsAppService = (
  db: SqliteDbClient,
  links: LocalResourceLinks,
  handlers: LocalResourceCleanupHandlers,
  check?: SubmissionCheck,
  log?: SessionExitWriter,
) => {
  const raw = createLocalSessionOperations(db, check, log);
  const cleanup = createSqliteResourceCleanup(db, links, handlers);
  const service = withLocalResourceViews(
    "session",
    links,
    { ...raw, query: createLocalSessionQuery(db, links.relatedLocalIds) },
    createLocalSourceMutations({
      db,
      kind: "session",
      links,
      get: raw.get,
      custom: ["create", "createQueuedWithEntry", "update", "importHistorical"],
    }),
  );
  const create = async <T extends Parameters<typeof raw.create>[0]>(
    input: T,
    run: (value: T & { id: string }) => ReturnType<typeof raw.create>,
    beforeInsert?: (row: { id: string; project_id: string | null }) => Promise<void>,
  ) => {
    const id = input.id ?? crypto.randomUUID();
    return withSessionOperation(db, id, async () => {
      if (raw.get(id)) return run({ ...input, id });
      await cleanup.beforeCreate("session", id);
      return admitLocalSource(
        links,
        "session",
        { id, project_id: input.project_id },
        async () => {
          await beforeInsert?.({ id, project_id: input.project_id });
          if (input.anchors?.length)
            await links.add({ type: "session", id, projectId: input.project_id, extensionId: "pstdio" }, input.anchors);
          const { anchors, ...local } = input;
          return enrichLocalResource("session", links, run({ ...local, id } as T & { id: string }));
        },
        { create: true },
      );
    });
  };
  const mutateAnchors = (id: string, refs: ResourceAnchor[] | ResourceRef[], operation: "add" | "remove") =>
    withSessionOperation(db, id, async () => {
      const current = raw.get(id);
      if (!current) return null;
      if (!current.project_id) throw new Error("Projectless sessions have no records resource links");
      return admitLocalSource(links, "session", current, async () => {
        const resource = { type: "session", id, projectId: current.project_id!, extensionId: "pstdio" };
        const changes =
          operation === "add"
            ? await links.add(resource, refs as ResourceAnchor[])
            : await links.remove(resource, refs);
        return changes.length ? { record: await service.get(id), changes } : null;
      });
    });
  return {
    ...service,
    withRemoval: createSqliteSessionRemovalOwner(db),
    remove: createSqliteSessionRemoval({ db, links, cleanup, handlers }),
    recoverResourceRemovals: cleanup.drain,
    get: (id: string, options: { includeIncomingAnchors?: boolean } = {}) =>
      enrichLocalResource("session", links, raw.get(id), { includeIncoming: options.includeIncomingAnchors }),
    create: (input: Parameters<typeof raw.create>[0], beforeInsert?: Parameters<typeof create>[2]) =>
      create(input, raw.create, beforeInsert),
    createQueuedWithEntry: (
      input: Parameters<typeof raw.createQueuedWithEntry>[0],
      beforeInsert?: Parameters<typeof create>[2],
    ) => create(input, raw.createQueuedWithEntry, beforeInsert),
    update: (id: string, input: Parameters<typeof raw.update>[1]) =>
      withSessionOperation(db, id, async () => {
        const run = async () => {
          const source = raw.get(id);
          const update = () => service.update(id, input);
          return source ? admitLocalSource(links, "session", source, update) : update();
        };
        return typeof input.session_file_id === "string" ? withSqliteFile(db, input.session_file_id, run) : run();
      }),
    importHistorical: (input: Parameters<typeof raw.importHistorical>[0]) =>
      withSessionOperation(db, input.record.id, async () => {
        const run = () =>
          admitLocalSource(links, "session", input.record, () => service.importHistorical(input), { create: true });
        const fileId = input.record.session_file_id;
        return fileId ? withSqliteFile(db, fileId, run) : run();
      }),
    addAnchors: (id: string, refs: ResourceAnchor[]) => mutateAnchors(id, refs, "add"),
    removeAnchors: (id: string, refs: ResourceRef[]) => mutateAnchors(id, refs, "remove"),
  };
};
