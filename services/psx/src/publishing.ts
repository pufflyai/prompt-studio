import { packageSha256, readExtensionPackage, registryVersionSchema } from "pstdio-extensions/distribution";
import { requirePublisher } from "./publishers";
import { getRelease, objectKey } from "./releases";
import { extensionReleases } from "./schema";
import type { PsxOptions } from "./service";

export const publishPackage = async (options: PsxOptions, request: Request, namespace: string) => {
  let bytes: Uint8Array;
  let manifest: Awaited<ReturnType<typeof readExtensionPackage>>["manifest"];
  let metadata: Record<string, unknown>;
  try {
    bytes = new Uint8Array(await request.arrayBuffer());
    const contents = await readExtensionPackage(bytes);
    manifest = contents.manifest;
    metadata = await contents.files.get("package.json")!.json();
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
    displayName:
      typeof metadata.displayName === "string" && metadata.displayName.trim()
        ? metadata.displayName.slice(0, 200)
        : manifest.name.slice(0, 200),
    description: typeof metadata.description === "string" ? metadata.description.slice(0, 4000) : "",
    icon:
      typeof metadata.icon === "string" && /^[a-zA-Z][a-zA-Z0-9-]{0,100}$/.test(metadata.icon) ? metadata.icon : null,
  };
  const previous = await getRelease(options.database, manifest.id, manifest.version);
  if (previous && previous.sha256 !== release.sha256) {
    return Response.json({ error: "Published versions cannot change" }, { status: 409 });
  }
  if (!previous) {
    await options.objects.put(objectKey(release), bytes);
    await options.database.insert(extensionReleases).values(release).onConflictDoNothing();
  }
  const saved = await getRelease(options.database, manifest.id, manifest.version);
  if (saved.sha256 !== release.sha256)
    return Response.json({ error: "Published versions cannot change" }, { status: 409 });
  return Response.json(
    { id: saved.extensionId, version: saved.version, sha256: saved.sha256 },
    { status: previous ? 200 : 201 },
  );
};
