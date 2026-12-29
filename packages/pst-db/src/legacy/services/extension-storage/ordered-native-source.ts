import { and, eq, sql } from "drizzle-orm";
import { createNativeSourceKey } from "pst-api-contracts";
import { NativeSourceRetiredError, type StorageOwner } from "pst-sync";
import type { NativeRecordSources } from "pst-sync/records";
import { documents } from "../../../db/schemas/documents";
import { records as current, owners } from "../../../db/schemas.pg";
import { decodeProjectionValue, projectionKey } from "../../../services/extension-storage/record-projection-codec";
import { type OrderedFieldMarker, orderedFieldMarkerId, readOrderedMarker } from "./ordered-native-metadata";
import { type OrderedTransaction, orderedOwnerWhere } from "./ordered-sql";

export const findOrderedNativeField = async (
  tx: Pick<OrderedTransaction, "select">,
  owner: StorageOwner,
  key: string,
) => {
  const [row] = await tx
    .select({
      recordId: current.record_id,
      lifetime: current.record_lifetime,
      sources: current.native_sources,
      deleted: current.deleted,
    })
    .from(current)
    .innerJoin(owners, orderedOwnerWhere(owners, owner))
    .where(
      and(
        orderedOwnerWhere(current, owner),
        sql`${current.revision} IS NOT NULL`,
        eq(current.deleted, false),
        sql`${current.native_sources} ? ${projectionKey(key)}`,
      ),
    )
    .limit(1);
  const source = row ? (decodeProjectionValue(row.sources as never) as unknown as NativeRecordSources)[key] : undefined;
  if (row && !row.deleted && source && "field" in source)
    return {
      recordId: row.recordId,
      field: source.field,
      lifetime: row.lifetime,
      source,
      generation: (await readOrderedMarker<OrderedFieldMarker>(tx, owner, orderedFieldMarkerId(key)))?.value.generation,
    };
  const [marker] = await tx
    .select({ id: documents.key })
    .from(documents)
    .where(and(orderedOwnerWhere(documents, owner), eq(documents.key, orderedFieldMarkerId(key))));
  if (marker) throw new NativeSourceRetiredError(row?.recordId);
  return undefined;
};

const sourceAddress = (sources: NativeRecordSources, key: string, lifetime: string, field?: string) => {
  if (Object.hasOwn(sources, key)) return key;
  // A moved record keeps its field's original binding key, so every declaration of the field shares one text.
  const bound = field && Object.entries(sources).find(([, source]) => "field" in source && source.field === field);
  if (bound) return bound[0];
  if (lifetime === "initial") return key;
  const occurrence = JSON.parse(lifetime) as string[];
  // A pending recreation and its accepted occurrence name the same authored lifetime.
  const authored = occurrence[0] === "pending" ? occurrence[1]! : occurrence[2]!;
  return createNativeSourceKey([key, authored]);
};

/** Resolve the ordered lifetime without loading a retired per-record Yjs document. */
export const orderedNativeAddress = async (
  tx: Pick<OrderedTransaction, "select">,
  owner: StorageOwner,
  input: { recordId: string; documentKey: string; field?: string },
) => {
  const [row] = await tx
    .select({ deleted: current.deleted, lifetime: current.record_lifetime, sources: current.native_sources })
    .from(current)
    .where(
      and(
        orderedOwnerWhere(current, owner),
        eq(current.record_id, input.recordId),
        sql`${current.revision} IS NOT NULL`,
      ),
    );
  if (!row || row.deleted) throw new NativeSourceRetiredError(input.recordId);
  const key = sourceAddress(
    decodeProjectionValue(row.sources as never) as unknown as NativeRecordSources,
    input.documentKey,
    row.lifetime,
    input.field,
  );
  const marker = await readOrderedMarker<OrderedFieldMarker>(tx, owner, orderedFieldMarkerId(key));
  return { documentKey: key, lifetime: row.lifetime, generation: marker?.value.generation };
};
