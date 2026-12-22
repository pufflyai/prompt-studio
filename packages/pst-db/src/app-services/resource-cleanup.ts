import { eq } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { projects, sessions, workspaces } from "../db/schemas.sqlite";
import { createSqliteResourceRemovals, type ResourceRemoval } from "../sqlite-services/resource-removals";
import type {
  LocalLinkChange,
  LocalResource,
  LocalResourceCleanupHandlers,
  LocalResourceLinks,
} from "./local-resource-links";

const resourceFor = (change: ResourceRemoval): LocalResource => ({
  type: change.kind,
  id: change.id,
  projectId: change.projectId,
  extensionId: "pstdio",
});
export const createSqliteResourceCleanup = (
  db: SqliteDbClient,
  links: LocalResourceLinks,
  handlers: LocalResourceCleanupHandlers,
) => {
  const journal = createSqliteResourceRemovals(db);
  const finish = async (entry: { key: string; change: ResourceRemoval }, notify: boolean) => {
    const change = entry.change;
    const alive =
      change.kind === "session"
        ? !!db.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, change.id)).get()
        : db.select({ deletedAt: workspaces.deleted_at }).from(workspaces).where(eq(workspaces.id, change.id)).get()
            ?.deletedAt === null;
    if (alive) throw new Error("A live local resource still owns this cleanup identity");
    const project = db.select({ id: projects.id }).from(projects).where(eq(projects.id, change.projectId)).get();
    const changes = project ? await links.removeResource(resourceFor(change)) : [];
    if (change.kind === "session") handlers.removeSessionEvents?.(change.projectId, change.id);
    journal.ack(entry.key, change);
    if (notify && changes.length) await handlers.onRepaired(changes);
    return changes;
  };
  const drain = async (entity?: { kind: ResourceRemoval["kind"]; id: string }, notify = true) => {
    const changes: LocalLinkChange[] = [];
    let after: string | undefined;
    do {
      const page = journal.pending({ limit: 200, after, entity });
      for (const entry of page) {
        try {
          changes.push(...(await finish(entry, notify)));
        } catch (error) {
          if (entity) throw error;
          handlers.onCleanupError(error, resourceFor(entry.change));
        }
      }
      after = page.length === 200 ? page.at(-1)!.key : undefined;
    } while (after);
    return changes;
  };
  return {
    beforeCreate: (kind: ResourceRemoval["kind"], id: string) => drain({ kind, id }),
    drain: () => drain(),
    async afterRemove(change: ResourceRemoval) {
      try {
        return await drain({ kind: change.kind, id: change.id }, false);
      } catch (error) {
        handlers.onCleanupError(error, resourceFor(change));
        return [];
      }
    },
  };
};
