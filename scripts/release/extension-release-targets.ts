import { join } from "node:path";
import { packageCatalogMetadata, type RegistryRelease } from "pstdio-extensions/distribution";
import { publishedExtensionDirs } from "../verify/verify-published-extensions";

export const extensionReleaseTargets = async (root: string, ids?: string[]) => {
  const targets = await Promise.all(
    (await publishedExtensionDirs(root)).map(async (dir) => {
      const manifest = await Bun.file(join(root, dir, "package.json")).json();
      return {
        dir,
        id: `${manifest.publisher}.${manifest.name}`,
        name: manifest.name as string,
        version: manifest.version as string,
        manifest,
      };
    }),
  );
  if (!ids) return targets;

  if (new Set(ids).size !== ids.length) throw new Error("Specify each extension ID once.");
  const byId = new Map(targets.map((target) => [target.id, target]));
  return ids.map((id) => {
    const target = byId.get(id);
    if (!target) throw new Error(`Unknown publishable extension: ${id}.`);
    return target;
  });
};

export const currentCatalogMetadata = (existing: RegistryRelease | undefined, manifest: Record<string, unknown>) => {
  const expected = packageCatalogMetadata(manifest);
  return (
    existing?.displayName === expected.displayName &&
    existing.description === expected.description &&
    existing.icon === expected.icon &&
    JSON.stringify(existing.extensionPack ?? null) === JSON.stringify(expected.extensionPack)
  );
};
