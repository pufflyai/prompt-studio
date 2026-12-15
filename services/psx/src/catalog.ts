import { and, asc, countDistinct, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { supportsExtensionApiVersion } from "pstdio-extensions/distribution";
import type { PsxDatabase } from "./database";
import { extensionReleases } from "./schema";

const availableRelease = and(
  ne(extensionReleases.extensionId, "pstdio.github"),
  eq(extensionReleases.withdrawn, false),
  sql`${extensionReleases.version} !~ '-'`,
);

export const catalogMetrics = async (database: PsxDatabase) => {
  const [row] = await database
    .select({ extensions: countDistinct(extensionReleases.extensionId) })
    .from(extensionReleases)
    .where(availableRelease);
  return new Response(
    `# TYPE pstdio_psx_available_extensions gauge\npstdio_psx_available_extensions ${row!.extensions}\n`,
    {
      headers: { "content-type": "text/plain; version=0.0.4", "cache-control": "no-store" },
    },
  );
};

/** Page identities in SQL; the registry never loads the entire release catalog to paginate it. */
export const catalogRequest = async (database: PsxDatabase, url: URL) => {
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const cursor = url.searchParams.get("cursor") ?? "";
  const apiVersion = url.searchParams.get("apiVersion");
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    (apiVersion !== null && !/^\d+\.\d+\.\d+$/.test(apiVersion)) ||
    (cursor && !/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(cursor))
  )
    return Response.json({ error: "Invalid catalog page" }, { status: 400 });
  const available = and(gt(extensionReleases.extensionId, cursor), availableRelease);
  const identities = await database
    .selectDistinctOn([extensionReleases.extensionId], { id: extensionReleases.extensionId })
    .from(extensionReleases)
    .where(available)
    .orderBy(asc(extensionReleases.extensionId))
    .limit(limit + 1);
  const page = identities.slice(0, limit);
  if (!page.length) return Response.json({ items: [], nextCursor: null });
  const releases = await database
    .select({
      id: extensionReleases.extensionId,
      version: extensionReleases.version,
      enginesPstdio: extensionReleases.enginesPstdio,
      displayName: extensionReleases.displayName,
      description: extensionReleases.description,
      icon: extensionReleases.icon,
      extensionPack: extensionReleases.extensionPack,
    })
    .from(extensionReleases)
    .where(
      and(
        available,
        inArray(
          extensionReleases.extensionId,
          page.map(({ id }) => id),
        ),
      ),
    );
  // Publication time need not follow semver order; previews must describe the release installation selects.
  const latest = new Map<string, (typeof releases)[number]>();
  for (const release of releases) {
    if (apiVersion && !supportsExtensionApiVersion(release.enginesPstdio, apiVersion)) continue;
    const previous = latest.get(release.id);
    if (!previous || Bun.semver.order(release.version, previous.version) > 0) latest.set(release.id, release);
  }
  const items = page.flatMap(({ id }) => {
    const row = latest.get(id);
    if (!row) return [];
    return [
      {
        id,
        version: row.version,
        displayName: (row.displayName?.trim() || id).slice(0, 200),
        description: row.description ?? "",
        icon: row.icon?.startsWith("./") ? `./api/${id.replace(".", "/")}/${row.version}/icon` : row.icon,
        extensionPack: row.extensionPack,
      },
    ];
  });
  return Response.json({ items, nextCursor: identities.length > limit ? page.at(-1)!.id : null });
};
