import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { withReviews } from "./review-query-indexes";
export const readReviewCounts = async (storage: ExtensionStorageApi, ids: string[]) => {
  if (!ids.length) return new Map<string, { total: number; pending: number; answered: number }>();
  if (ids.length > 100) {
    const result = new Map<string, { total: number; pending: number; answered: number }>();
    for (let start = 0; start < ids.length; start += 100)
      for (const [id, counts] of await readReviewCounts(storage, ids.slice(start, start + 100))) result.set(id, counts);
    return result;
  }
  const result = await withReviews(storage, "page", { ticketIds: ids }, (models, selection) =>
    models.summarize({ selection, summary: "perTicket" }),
  );
  const groups = new Map(result.groups.map((group) => [String(group.values[0]), group]));
  return new Map(
    ids.map((id) => {
      const group = groups.get(id);
      return [
        id,
        { total: group?.count ?? 0, pending: group?.metrics?.pending ?? 0, answered: group?.metrics?.answered ?? 0 },
      ];
    }),
  );
};
