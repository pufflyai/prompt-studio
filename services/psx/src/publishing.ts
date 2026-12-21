import { and, eq } from "drizzle-orm";
import {
  manifestFields,
  packageCatalogMetadata,
  packageSha256,
  readExtensionPackage,
  registryVersionSchema,
} from "pst-extensions/distribution";
import { requirePublisher } from "./publishers";
import { getRelease, iconObjectKey, objectKey } from "./releases";
import { extensionReleases } from "./schema";
import type { PsxOptions } from "./service";

export const publishPackage = async (options: PsxOptions, request: Request, namespace: string) => {
  let bytes: Uint8Array;
  let manifest: Awaited<ReturnType<typeof readExtensionPackage>>["manifest"];
  let metadata: Record<string, unknown>;
  let icon: Uint8Array | undefined;
  try {
    bytes = new Uint8Array(await request.arrayBuffer());
    const contents = await readExtensionPackage(bytes);
    manifest = contents.manifest;
    metadata = await contents.files.get("package.json")!.json();
    if (typeof metadata.icon === "string" && metadata.icon.startsWith("./"))
      icon = new Uint8Array(await contents.files.get(metadata.icon.slice(2))!.arrayBuffer());
  } catch {
    return Response.json({ error: "Invalid extension package" }, { status: 400 });
  }
  requirePublisher(namespace, manifest.publisher);
  if (!registryVersionSchema.safeParse(manifest.version).success) {
    return Response.json({ error: "Invalid registry version" }, { status: 400 });
  }
  const release = {
    extensionId: manifest.id,
    version: manifest.version,
    enginesPstdio: manifest.enginesPstdio,
    sha256: packageSha256(bytes),
    ...packageCatalogMetadata(metadata, manifest),
  };
  const previous = await getRelease(options.database, manifest.id, manifest.version);
  if (previous && previous.sha256 !== release.sha256) {
    return Response.json({ error: "Published versions cannot change" }, { status: 409 });
  }
  // Only new releases must meet today's floor. An exact retry repairs derived catalog data.
  if (!previous && manifestFields(metadata, "publish").error) {
    return Response.json({ error: "Invalid extension package" }, { status: 400 });
  }
  if (icon) await options.objects.put(iconObjectKey(release), icon, "image/svg+xml");
  if (!previous) {
    await options.objects.put(objectKey(release), bytes);
    await options.database.insert(extensionReleases).values(release).onConflictDoNothing();
  }
  const saved = await getRelease(options.database, manifest.id, manifest.version);
  if (saved.sha256 !== release.sha256)
    return Response.json({ error: "Published versions cannot change" }, { status: 409 });
  // Identical retries also recover derived catalog metadata after a registry schema upgrade.
  await options.database
    .update(extensionReleases)
    .set({
      displayName: release.displayName,
      description: release.description,
      icon: release.icon,
      extensionPack: release.extensionPack,
    })
    .where(and(eq(extensionReleases.extensionId, manifest.id), eq(extensionReleases.version, manifest.version)));
  return Response.json(
    { id: saved.extensionId, version: saved.version, sha256: saved.sha256 },
    { status: previous ? 200 : 201 },
  );
};
