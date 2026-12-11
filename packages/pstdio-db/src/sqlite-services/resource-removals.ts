import { and, eq, gt, gte, lt, sql } from "drizzle-orm";
import { meta } from "../db/schemas.sqlite";
import type { CoreClient } from "./client";

type ResourceKind = "session" | "workspace";
export interface ResourceRemoval {
  kind: ResourceKind;
  id: string;
  projectId: string;
}
const prefix = "resource:removal:";
const entityPrefix = (kind: ResourceKind, id: string) => `${prefix}${JSON.stringify([kind, id])}:`;
const endPrefix = (value: string) => `${value.slice(0, -1)};`;
const parse = (value: unknown) => {
  const record = value as Partial<ResourceRemoval> | null;
  if (
    !record ||
    (record.kind !== "session" && record.kind !== "workspace") ||
    typeof record.id !== "string" ||
    typeof record.projectId !== "string"
  )
    throw new Error("Invalid resource removal metadata");
  return record as ResourceRemoval;
};
export const createSqliteResourceRemovals = (db: CoreClient) => ({
  enqueue(change: ResourceRemoval) {
    const key = `${entityPrefix(change.kind, change.id)}${crypto.randomUUID()}`;
    // One small ordered-repair receipt, removed after durable cross-file link cleanup or project teardown.
    db.insert(meta).values({ key, value: change }).run();
    return key;
  },
  pending(input: { limit: number; after?: string; entity?: { kind: ResourceKind; id: string } }) {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 200)
      throw new Error("Invalid resource cleanup page");
    const scope = input.entity ? entityPrefix(input.entity.kind, input.entity.id) : prefix;
    return db
      .select({ key: meta.key, value: meta.value })
      .from(meta)
      .where(
        and(gte(meta.key, scope), lt(meta.key, endPrefix(scope)), input.after ? gt(meta.key, input.after) : undefined),
      )
      .orderBy(meta.key)
      .limit(input.limit)
      .all()
      .map(({ key, value }) => ({ key, change: parse(value) }));
  },
  ack(key: string, change: ResourceRemoval) {
    return !!db
      .delete(meta)
      .where(and(eq(meta.key, key), eq(meta.value, change)))
      .returning({ key: meta.key })
      .get();
  },
});
export const dropProjectResourceRemovals = (db: CoreClient, projectId: string) =>
  db
    .delete(meta)
    .where(
      and(
        gte(meta.key, prefix),
        lt(meta.key, endPrefix(prefix)),
        eq(sql<string>`json_extract(${meta.value}, '$.projectId')`, projectId),
      ),
    )
    .run();
