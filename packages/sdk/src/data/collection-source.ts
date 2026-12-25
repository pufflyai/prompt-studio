import type { StorageRecordIndex } from "pst-api-contracts/extension-kernel";
import { type CollectionQueryField, type CollectionViewSelection, readCollectionViewPage } from "./collection-view";

type CollectionSourceDefinition = {
  index: StorageRecordIndex;
  fields?: Record<string, CollectionQueryField>;
  idField?: string;
  titleField?: string;
};
type CollectionSourceRequest = Pick<CollectionViewSelection, "page" | "filter" | "sorts" | "groups">;

export const sourceSelection = (
  { index, idField, titleField, fields }: Required<CollectionSourceDefinition>,
  params: CollectionSourceRequest,
): CollectionViewSelection => ({
  index: index.name,
  fields,
  select: [
    ...new Set([
      idField,
      titleField,
      ...(params.page?.fields ?? []).flatMap((name) => (fields[name] ? [fields[name].field] : [])),
    ]),
  ],
  where: { field: idField, op: "notEmpty" },
  filter: params.filter,
  sorts: params.sorts,
  orderBy: index.orderBy,
  groups: params.groups,
  searchFields: params.page?.searchFields ?? params.page?.fields ?? ["title"],
  page: params.page,
});

/**
 * Declare an indexed projection independently of any views. Read raw records
 * with the same paging, filters and field mappings as the native adapters.
 * Spread the source into collectionViewQuery or collectionTableQuery to reuse it.
 */
export const defineCollectionSource = (definition: CollectionSourceDefinition) => {
  const { index, idField = "id", titleField = "title" } = definition;
  const fields: Record<string, CollectionQueryField> = {
    title: { field: titleField, kind: "string", sortable: true },
    ...definition.fields,
  };
  const source = { index, idField, titleField, fields };
  return {
    ...source,
    read: (storage: Parameters<typeof readCollectionViewPage>[0], request: CollectionSourceRequest = {}) =>
      readCollectionViewPage(storage, sourceSelection(source, request)),
  };
};
