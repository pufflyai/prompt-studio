import type { ExtensionContextBase, StoragePredicate } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { requireSaved } from "./storage";

const positionSchema = z.object({ createdAt: z.string(), id: z.string() }).nullable();

/** A durable round-robin keyset over immutable keys. Changes made while processing
 * a page cannot invalidate its position, and failed newest work cannot starve old work. */
export async function learningPage(
  ctx: ExtensionContextBase,
  name: "sources" | "cancellations" | "reviews",
  index: string,
  where: StoragePredicate,
) {
  const records = ctx.storage.records;
  const cursor = await records.read(records.id(`learning-cursor:${name}`));
  const position = cursor.exists && !cursor.deleted ? positionSchema.parse(cursor.value) : null;
  const query = (after: typeof position) =>
    records.query({
      index,
      where: after
        ? {
            all: [
              where,
              {
                any: [
                  { field: "createdAt", op: "lt", value: after.createdAt },
                  {
                    all: [
                      { field: "createdAt", op: "eq", value: after.createdAt },
                      { field: "id", op: "lt", value: after.id },
                    ],
                  },
                ],
              },
            ],
          }
        : where,
      limit: 50,
      fields: ["id", "createdAt"],
    });
  let page = await query(position);
  if (!page.records.length && position) page = await query(null);
  const last = page.records.at(-1);
  const next =
    last && page.records.length === 50
      ? positionSchema.parse({ id: last.fields.id, createdAt: last.fields.createdAt })
      : null;
  const change = {
    operationId: crypto.randomUUID(),
    edits: [{ recordId: cursor.recordId, expectedRevision: cursor.revision, replace: next }],
  };
  const outcome = cursor.exists ? await records.commitIfCurrent(change) : await records.commit(change);
  if (outcome) requireSaved(outcome);
  return page;
}
