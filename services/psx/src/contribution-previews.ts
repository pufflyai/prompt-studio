import { and, eq, isNull } from "drizzle-orm";
import { MAX_CONTRIBUTION_PREVIEW_BYTES, packageSha256, readContributionPreview } from "pstdio-extensions/distribution";
import { getRelease } from "./releases";
import { extensionReleases } from "./schema";
import type { PsxOptions } from "./service";

type Release = typeof extensionReleases.$inferSelect;
const previewKey = (release: Release, sha256: string) =>
  `${release.extensionId}/${release.version}/preview/${sha256}.json`;

const downloadContributionPreview = async (options: PsxOptions, release: Release, sha256: string) => {
  if (release.previewSha256 !== sha256) return Response.json({ error: "Preview not found" }, { status: 404 });
  return new Response(new Uint8Array(await options.objects.get(previewKey(release, sha256))), {
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=31536000, immutable",
      etag: `"${sha256}"`,
    },
  });
};

const publishContributionPreview = async (options: PsxOptions, release: Release, request: Request) => {
  if (release.withdrawn) return Response.json({ error: "Release is withdrawn" }, { status: 409 });

  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    for await (const chunk of request.body) {
      size += chunk.byteLength;
      if (size > MAX_CONTRIBUTION_PREVIEW_BYTES)
        return Response.json({ error: "Contribution preview is too large" }, { status: 413 });
      chunks.push(chunk);
    }
  }

  let bytes: Uint8Array;
  try {
    const preview = readContributionPreview(Buffer.concat(chunks, size), {
      id: release.extensionId,
      version: release.version,
      sha256: release.sha256,
    });
    bytes = new TextEncoder().encode(JSON.stringify(preview));
  } catch {
    return Response.json({ error: "Invalid contribution preview for this release" }, { status: 400 });
  }

  const sha256 = packageSha256(bytes);
  const immutable = () => Response.json({ error: "Published contribution previews cannot change" }, { status: 409 });
  if (release.previewSha256 && release.previewSha256 !== sha256) return immutable();
  if (!release.previewSha256) {
    await options.objects.put(previewKey(release, sha256), bytes, "application/json");
    await options.database
      .update(extensionReleases)
      .set({ previewSha256: sha256 })
      .where(
        and(
          eq(extensionReleases.extensionId, release.extensionId),
          eq(extensionReleases.version, release.version),
          eq(extensionReleases.withdrawn, false),
          isNull(extensionReleases.previewSha256),
        ),
      );
    const saved = await getRelease(options.database, release.extensionId, release.version);
    if (saved?.previewSha256 !== sha256) return immutable();
  }
  return Response.json({ schemaVersion: 1, sha256 }, { status: release.previewSha256 ? 200 : 201 });
};

export const contributionPreviewRequest = (options: PsxOptions, release: Release, request: Request, hash?: string) => {
  if (request.method === "GET" && hash) return downloadContributionPreview(options, release, hash);
  if (request.method === "POST" && !hash) return publishContributionPreview(options, release, request);
  return Response.json({ error: "Not found" }, { status: 404 });
};
