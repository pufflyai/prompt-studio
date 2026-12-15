import { and, eq } from "drizzle-orm";
import { catalogMetrics, catalogRequest } from "./catalog";
import { contributionPreviewRequest } from "./contribution-previews";
import type { PsxDatabase } from "./database";
import type { createPackageObjects } from "./objects";
import {
  createPublisherIdentityVerifier,
  PublisherRequestError,
  publisherRequest,
  readPublisherCredential,
  requirePublisher,
} from "./publishers";
import { publishPackage } from "./publishing";
import { getRelease, iconObjectKey, objectKey } from "./releases";
import { downloadRuntimeBundle, listRuntimeBundles, publishRuntimeBundle } from "./runtime-bundles";
import { extensionReleases } from "./schema";

export interface PsxOptions {
  database: PsxDatabase;
  objects: Awaited<ReturnType<typeof createPackageObjects>>;
  accountIssuer?: string;
}
const listVersions = async (database: PsxDatabase, id: string) => {
  const [rows, bundles] = await Promise.all([
    database.select().from(extensionReleases).where(eq(extensionReleases.extensionId, id)),
    listRuntimeBundles(database, id),
  ]);
  return Response.json({
    versions: rows.map((row) => ({
      id,
      version: row.version,
      enginesPstdio: row.enginesPstdio,
      sha256: row.sha256,
      withdrawn: row.withdrawn,
      displayName: row.displayName,
      description: row.description,
      icon: row.icon,
      ...(row.extensionPack ? { extensionPack: row.extensionPack } : {}),
      publishedAt: row.publishedAt.toISOString(),
      ...(row.previewSha256 ? { preview: { schemaVersion: 1, sha256: row.previewSha256 } } : {}),
      bundles: bundles
        .filter((bundle) => bundle.version === row.version)
        .map(({ host, sha256, sizeBytes }) => ({
          host,
          sha256,
          sizeBytes,
          sourceSha256: row.sha256,
        })),
    })),
  });
};
const releaseRequest = async (options: PsxOptions, request: Request, match: RegExpExecArray) => {
  const [, publisher, name, version, action, hash] = match;
  if (hash && action !== "bundles" && action !== "preview")
    return Response.json({ error: "Not found" }, { status: 404 });
  const id = `${publisher}.${name}`;
  if (request.method === "POST") requirePublisher(await readPublisherCredential(options.database, request), publisher!);
  if (request.method === "GET" && version === "versions" && !action) return listVersions(options.database, id);
  const release = await getRelease(options.database, id, version);
  if (!release) return Response.json({ error: "Release not found" }, { status: 404 });
  if (request.method === "GET" && action === "icon" && release.icon?.startsWith("./"))
    return new Response(new Uint8Array(await options.objects.get(iconObjectKey(release))), {
      headers: {
        "content-type": "image/svg+xml",
        "cache-control": "public, max-age=31536000, immutable",
        "content-security-policy": "default-src 'none'; sandbox",
        "x-content-type-options": "nosniff",
        etag: `"${release.sha256}"`,
      },
    });
  if (action === "preview") return contributionPreviewRequest(options, release, request, hash);
  if (action === "bundles") {
    if (request.method === "GET" && hash) return downloadRuntimeBundle(options, release, hash);
    if (request.method === "POST" && !hash) return publishRuntimeBundle(options, release, request);
  }
  if (request.method === "GET" && action === "file") {
    return new Response(new Uint8Array(await options.objects.get(objectKey(release))), {
      headers: {
        "content-type": "application/gzip",
        "cache-control": "public, max-age=31536000, immutable",
        "content-disposition": `attachment; filename="${id}-${version}.tgz"`,
        etag: `"${release.sha256}"`,
      },
    });
  }
  if (request.method === "POST" && action === "withdraw") {
    await options.database
      .update(extensionReleases)
      .set({ withdrawn: true })
      .where(and(eq(extensionReleases.extensionId, id), eq(extensionReleases.version, version)));
    return Response.json({ id, version, withdrawn: true });
  }
  return Response.json({ error: "Not found" }, { status: 404 });
};
const publicRequest = async (options: PsxOptions, request: Request, path: string) => {
  if (request.method === "GET" && path === "/health") {
    await options.database.select({ id: extensionReleases.extensionId }).from(extensionReleases).limit(1);
    return Response.json({ status: "ok" });
  }
  if (request.method === "GET" && path === "/api/catalog/metrics") return catalogMetrics(options.database);
  if (request.method === "GET" && path === "/api/catalog")
    return catalogRequest(options.database, new URL(request.url));
  if (request.method === "POST" && path === "/api/-/publish")
    return publishPackage(options, request, await readPublisherCredential(options.database, request));
  return null;
};

export const createPsx = (options: PsxOptions) => {
  const identity = options.accountIssuer ? createPublisherIdentityVerifier(options.accountIssuer) : undefined;
  return async (request: Request) => {
    const path = new URL(request.url).pathname;
    try {
      const publisher = await publisherRequest(options.database, identity, request, path);
      if (publisher) return publisher;
      const publicResponse = await publicRequest(options, request, path);
      if (publicResponse) return publicResponse;
      const match =
        /^\/api\/([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)\/(versions|[0-9][0-9A-Za-z.-]*)(?:\/(file|withdraw|bundles|preview|icon)(?:\/([a-f0-9]{64}))?)?$/.exec(
          path,
        );
      if (!match) return Response.json({ error: "Not found" }, { status: 404 });
      return await releaseRequest(options, request, match);
    } catch (error) {
      if (error instanceof PublisherRequestError)
        return Response.json(
          { error: error.message },
          { status: error.status, headers: { "cache-control": "no-store" } },
        );
      console.error("PSX request failed", error instanceof Error ? error.name : "unknown");
      return Response.json({ error: "Registry temporarily unavailable" }, { status: 503 });
    }
  };
};
