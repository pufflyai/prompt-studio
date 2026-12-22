import { type CollectionQueryField, filterCollectionRows } from "@pstdio/sdk/data";
import type { ViewFilterGroup } from "@pstdio/sdk/extensions";
import type { AttributeDescriptor, KanbanRendererRow } from "../kanban-renderer/types";
import { getAttributeValue } from "./collection-view-fields";

export { resolveViewDay } from "@pstdio/sdk/data";

/** Rules that are incomplete or no longer fit a field are skipped, so they never hide rows. */
export const filterRowsByView = <TRow extends KanbanRendererRow>(
  rows: TRow[],
  filter: ViewFilterGroup,
  fields: AttributeDescriptor[],
  today = new Date(),
) => {
  const columns = new Map(fields.map((field) => [field.id, field]));
  const queryFields = Object.fromEntries(
    fields.map(({ id, type, filterable }) => [
      id,
      {
        field: id,
        kind: type.kind,
        filterable,
        ...(type.kind === "boolean" ? { legacyValues: type.legacyValues } : {}),
      } satisfies CollectionQueryField,
    ]),
  );
  return filterCollectionRows(
    rows,
    filter,
    queryFields,
    (row, key) => getAttributeValue(row, columns.get(key)!),
    today,
  );
};

/** The number of rules a person sees in the criteria row and the Filter button. */
export const countFilterRules = (filter: ViewFilterGroup) =>
  filter.rules.length + (filter.groups ?? []).reduce((count, group) => count + group.rules.length, 0);
