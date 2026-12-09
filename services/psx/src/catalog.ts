import { and, asc, eq, gt, sql } from "drizzle-orm";
import type { PsxDatabase } from "./database";
import { extensionReleases } from "./schema";

/** Page identities in SQL; the registry never loads the entire release catalog to paginate it. */
export const catalogRequest = async (database: PsxDatabase, url: URL) => {
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const cursor = url.searchParams.get("cursor") ?? "";
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    (cursor && !/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(cursor))
  )
    return Response.json({ error: "Invalid catalog page" }, { status: 400 });
  const rows = await database
    .selectDistinctOn([extensionReleases.extensionId], {
      id: extensionReleases.extensionId,
      displayName: extensionReleases.displayName,
      description: extensionReleases.description,
      icon: extensionReleases.icon,
    })
    .from(extensionReleases)
    .where(
      and(
        gt(extensionReleases.extensionId, cursor),
        eq(extensionReleases.withdrawn, false),
        sql`${extensionReleases.version} !~ '-'`,
      ),
    )
    .orderBy(asc(extensionReleases.extensionId), sql`${extensionReleases.publishedAt} desc`)
    .limit(limit + 1);
  const items = rows.slice(0, limit).map((row) => ({
    ...row,
    displayName: (row.displayName?.trim() || row.id).slice(0, 200),
    description: row.description ?? "",
  }));
  return Response.json({ items, nextCursor: rows.length > limit ? items.at(-1)!.id : null });
};
