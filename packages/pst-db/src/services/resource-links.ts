import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { ResourceAnchor, ResourceRef, ResourceRole } from "pst-api-contracts/extension-kernel";
import type { DbClient } from "../db/connection.pglite";
import { resource_links as edges } from "../db/schemas/resource-links";
import { dialectExpression } from "../db/sqlite/dialect";
import { ensureStorageOwner, storageOwnerKey } from "./extension-storage/storage-owner-key";
import { queryRelatedResources } from "./related-resource-query";
import {
  type ResourceLinkRow,
  resolveResourceLinkRows,
  resourceLinkQuery,
  sourceOwner,
  targetOwner,
} from "./resource-link-rows";
import { lockResourceLinkSource } from "./resource-link-source";

type Database = Pick<DbClient, "select" | "insert" | "delete" | "update" | "transaction" | "execute">;
export type CanonicalResource = ResourceRef & { projectId: string; extensionId: string };
type Edge = ResourceLinkRow;

const sourceMatch = (ref: CanonicalResource, ids?: string[]) =>
  and(
    eq(edges.source_owner, storageOwnerKey({ workbenchId: ref.projectId, extensionId: ref.extensionId })),
    eq(edges.source_kind, ref.type),
    ids ? inArray(edges.source_id, ids) : eq(edges.source_id, ref.id),
  );
const targetMatch = (ref: CanonicalResource, ids?: string[]) =>
  and(
    eq(edges.target_owner, storageOwnerKey({ workbenchId: ref.projectId, extensionId: ref.extensionId })),
    eq(edges.target_kind, ref.type),
    ids ? inArray(edges.target_id, ids) : eq(edges.target_id, ref.id),
  );
const physicalKeyColumns = [
  edges.source_owner,
  edges.source_kind,
  edges.source_id,
  edges.target_owner,
  edges.target_kind,
  edges.target_id,
];
const keyColumns = [
  sourceOwner.extension_id,
  edges.source_kind,
  edges.source_id,
  targetOwner.extension_id,
  edges.target_kind,
  edges.target_id,
];
const key = (row: Edge) => [
  row.source_owner,
  row.source_kind,
  row.source_id,
  row.target_owner,
  row.target_kind,
  row.target_id,
];
const item = (row: Edge) => {
  const { sourceRef, ...details } = row.details;
  return {
    source: {
      ...sourceRef,
      projectId: row.project_id,
      extensionId: row.source_owner,
      type: row.source_kind,
      id: row.source_id,
    },
    target: {
      ...details,
      projectId: row.project_id,
      extensionId: row.target_owner,
      type: row.target_kind,
      id: row.target_id,
      role: row.role,
    },
  };
};

// Creation and legacy adapters use this inside their existing database transaction.
export const writeResourceLinks = async (
  db: Database,
  resource: CanonicalResource,
  anchors: ResourceAnchor[],
  details = anchors,
  preserveExisting = false,
) => {
  const rows = new Map<string, typeof edges.$inferInsert>();
  if (!anchors.length) return [];
  const sourceId = await ensureStorageOwner(db, { workbenchId: resource.projectId, extensionId: resource.extensionId });
  for (const [position, anchor] of anchors.entries()) {
    if (anchor.projectId && anchor.projectId !== resource.projectId)
      throw new Error("Resource belongs to another project.");
    if (!anchor.extensionId) throw new Error("Resource owner is required.");
    rows.set(JSON.stringify([anchor.extensionId, anchor.type, anchor.id]), {
      source_owner: sourceId,
      source_kind: resource.type,
      source_id: resource.id,
      target_owner: await ensureStorageOwner(db, { workbenchId: resource.projectId, extensionId: anchor.extensionId }),
      target_kind: anchor.type,
      target_id: anchor.id,
      role: anchor.role ?? "context",
      details: {
        ...details[position]!,
        sourceRef: { label: resource.label, icon: resource.icon, shorthand: resource.shorthand },
      },
    });
  }
  if (!rows.size) return [];
  // An identity-only link refresh must retain saved presentation at both endpoints.
  const mergedDetails = dialectExpression(
    sql`(excluded.details || jsonb_strip_nulls(jsonb_build_object(
    'label', coalesce(excluded.details->'label', ${edges.details}->'label'),
    'icon', coalesce(excluded.details->'icon', ${edges.details}->'icon'),
    'shorthand', coalesce(excluded.details->'shorthand', ${edges.details}->'shorthand')
  )) || jsonb_build_object('sourceRef',
    coalesce(${edges.details}->'sourceRef', '{}'::jsonb) || (excluded.details->'sourceRef')))`,
    sql`json_patch(json_patch('{}',json_object('label',${edges.details}->'label','icon',${edges.details}->'icon','shorthand',${edges.details}->'shorthand','sourceRef',json(coalesce(${edges.details}->'sourceRef','{}')))),excluded.details)`,
  );
  const changed = await db
    .insert(edges)
    .values([...rows.values()])
    .onConflictDoUpdate({
      target: physicalKeyColumns,
      set: { role: sql`excluded.role`, details: mergedDetails },
      // Identity and role are already stored in dedicated columns. Legacy details may omit them.
      setWhere: preserveExisting
        ? sql`false`
        : dialectExpression(
            sql`${edges.role} is distinct from excluded.role or
        (${edges.details} - array['extensionId', 'projectId', 'type', 'id', 'role']) is distinct from
        (${mergedDetails} - array['extensionId', 'projectId', 'type', 'id', 'role'])`,
            sql`${edges.role} IS DISTINCT FROM excluded.role OR NOT json_equal(json_remove(${edges.details},'$.extensionId','$.projectId','$.type','$.id','$.role'),json_remove(${mergedDetails},'$.extensionId','$.projectId','$.type','$.id','$.role'))`,
          ),
    })
    .returning();
  return (await resolveResourceLinkRows(db, changed)).map(item);
};

const decodeCursor = (cursor: string) => {
  let values: unknown;
  try {
    values = JSON.parse(Buffer.from(cursor, "base64url").toString());
  } catch {
    throw new Error("Invalid resource link cursor.");
  }
  if (!Array.isArray(values) || values.length !== 6 || values.some((value) => typeof value !== "string"))
    throw new Error("Invalid resource link cursor.");

  return values as string[];
};
const refsMatch = (resource: CanonicalResource, refs: ResourceRef[]) =>
  and(
    sourceMatch(resource),
    or(...refs.map((ref) => targetMatch({ ...ref, projectId: resource.projectId, extensionId: ref.extensionId! }))),
  );

export const createResourceLinksDBService = (db: Database) => ({
  related: (input: Parameters<typeof queryRelatedResources>[1]) => queryRelatedResources(db, input),
  add: (resource: CanonicalResource, anchors: ResourceAnchor[], details = anchors, preserveExisting = false) =>
    db.transaction(async (tx) => {
      const touchSource = await lockResourceLinkSource(tx, resource);
      const changed = await writeResourceLinks(tx, resource, anchors, details, preserveExisting);
      if (changed.length) await touchSource();
      return changed;
    }),
  find: async (resource: CanonicalResource, refs: ResourceRef[]) => {
    if (!refs.length) return [];
    const rows = await resourceLinkQuery(db).where(
      and(
        sourceMatch(resource),
        or(...refs.map((ref) => targetMatch({ ...ref, projectId: resource.projectId, extensionId: ref.extensionId! }))),
      ),
    );
    return rows.map(item);
  },
  remove: async (resource: CanonicalResource, refs: ResourceRef[]) =>
    db.transaction(async (tx) => {
      const touchSource = await lockResourceLinkSource(tx, resource);
      if (!refs.length) return [];
      const changed = await tx
        .delete(edges)
        .where(
          and(
            sourceMatch(resource),
            or(
              ...refs.map((ref) =>
                targetMatch({ ...ref, projectId: resource.projectId, extensionId: ref.extensionId! }),
              ),
            ),
          ),
        )
        .returning();
      if (changed.length) await touchSource();
      return (await resolveResourceLinkRows(tx, changed)).map(item);
    }),
  removeValidated: async (
    resource: CanonicalResource,
    refs: ResourceRef[],
    validated: Array<ReturnType<typeof item>>,
  ) => {
    if (!refs.length) return [];
    return db.transaction(async (tx) => {
      const touchSource = await lockResourceLinkSource(tx, resource);
      const current = await resourceLinkQuery(tx)
        .where(refsMatch(resource, refs))
        .orderBy(...keyColumns)
        .for("update");
      const snapshot = (items: Array<ReturnType<typeof item>>) => items.map((edge) => JSON.stringify(edge)).sort();
      if (JSON.stringify(snapshot(current.map(item))) !== JSON.stringify(snapshot(validated))) return null;
      // Lock and compare the complete batch before deleting any validated edge.
      if (!current.length) return [];
      const changed = await tx
        .delete(edges)
        .where(and(sourceMatch(resource), or(...current.map((row) => targetMatch(item(row).target)))))
        .returning();
      if (changed.length) await touchSource();
      return (await resolveResourceLinkRows(tx, changed)).map(item);
    });
  },
  removeResource: (resource: CanonicalResource) =>
    db.transaction(async (tx) => {
      const changed = await tx
        .delete(edges)
        .where(or(sourceMatch(resource), targetMatch(resource)))
        .returning();
      return (await resolveResourceLinkRows(tx, changed)).map(item);
    }),
  list: (input: {
    resource: CanonicalResource;
    direction?: "outgoing" | "incoming" | "both";
    role?: ResourceRole;
    cursor?: string;
    limit?: number;
  }) => listResourceLinks(db, { ...input, resources: [input.resource] }),
  listMany: (input: {
    resources: CanonicalResource[];
    direction?: "outgoing" | "incoming" | "both";
    role?: ResourceRole;
    cursor?: string;
    limit?: number;
  }) => listResourceLinks(db, input),
});

const listResourceLinks = async (
  db: Database,
  input: {
    resources: CanonicalResource[];
    direction?: "outgoing" | "incoming" | "both";
    role?: ResourceRole;
    cursor?: string;
    limit?: number;
  },
) => {
  const direction = input.direction ?? "outgoing";
  const limit = input.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Limit must be between 1 and 100.");
  if (!input.resources.length) return { items: [] };
  // A batch from one collection shares its project, owner and kind. Match that
  // scope once instead of asking Postgres to plan a separate branch for each ID.
  const scopes = new Map<string, { resource: CanonicalResource; ids: string[] }>();
  for (const resource of input.resources) {
    const key = JSON.stringify([resource.projectId, resource.extensionId, resource.type]);
    const group = scopes.get(key);
    if (group) group.ids.push(resource.id);
    else scopes.set(key, { resource, ids: [resource.id] });
  }
  const match = or(
    ...Array.from(scopes.values(), ({ resource, ids }) => {
      if (direction === "incoming") return targetMatch(resource, ids);
      if (direction === "both") return or(sourceMatch(resource, ids), targetMatch(resource, ids));
      return sourceMatch(resource, ids);
    }),
  );
  const conditions = [match];
  if (input.role) conditions.push(eq(edges.role, input.role));
  if (input.cursor) {
    const values = decodeCursor(input.cursor);
    conditions.push(
      sql`(${sql.join(keyColumns, sql`, `)}) > (${sql.join(
        values.map((value) => sql`${value}`),
        sql`, `,
      )})`,
    );
  }
  const rows = await resourceLinkQuery(db)
    .where(and(...conditions))
    .orderBy(...keyColumns)
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  return {
    items: page.map(item),
    ...(rows.length > limit
      ? { nextCursor: Buffer.from(JSON.stringify(key(page.at(-1)!))).toString("base64url") }
      : {}),
  };
};
