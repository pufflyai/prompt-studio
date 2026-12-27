import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type ExtensionApiMode, extensionApiIdentity, legacyExtensionApi } from "pst-api-contracts/extension-host";
import {
  createRegistryClient,
  type ExtensionCatalog,
  type ExtensionCatalogEntry,
  ExtensionRegistryUnavailableError,
  parseExtensionCatalog,
} from "pst-extensions/distribution";
import { resolvePstHome } from "pst-paths";
import { currentPackDetails, isRetiredExtension } from "./retired-extensions";

const catalogEntry = (
  registry: string,
  item: { id: string; displayName: string; description: string; icon?: string | null; extensionPack?: string[] | null },
) => {
  return {
    installName: item.id,
    extensionId: item.id,
    publisher: item.id.split(".")[0],
    displayName: item.displayName.trim() || item.id,
    description: item.description,
    ...(item.extensionPack ? { extensionPack: item.extensionPack } : {}),
    ...(item.icon && {
      icon: item.icon.startsWith("./api/") ? new URL(item.icon, `${registry.replace(/\/$/, "")}/`).href : item.icon,
    }),
    origin: { kind: "registry" as const, url: registry, path: item.id, ref: `psx:${registry}` },
  };
};

const inflight = new Map<string, Promise<ExtensionCatalog>>();
const readRegistryCatalog = (registry: string, mode: ExtensionApiMode = legacyExtensionApi) => {
  const key = JSON.stringify([registry, extensionApiIdentity(mode)]);
  const active = inflight.get(key);
  if (active) return active;
  const load = (async () => {
    const directory = join(resolvePstHome(), "cache", "registry-catalog");
    const path = join(directory, `${createHash("sha256").update(key).digest("hex")}.json`);
    const client = createRegistryClient(registry);
    try {
      const entries: ExtensionCatalogEntry[] = [];
      const cursors = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await client.catalog(cursor, undefined, mode.apiVersion);
        entries.push(...page.items.map((item) => catalogEntry(registry, item)));
        cursor = page.nextCursor ?? undefined;
        if (cursor && cursors.has(cursor)) throw new Error("Registry repeated a catalog page");
        if (cursor) cursors.add(cursor);
      } while (cursor);
      const catalog = parseExtensionCatalog({ version: 1, extensions: entries });
      await mkdir(directory, { recursive: true });
      const temporary = `${path}.${crypto.randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(catalog));
      await rename(temporary, path);
      return catalog;
    } catch {
      // Catalog availability cannot hide already installed tools or require their code to be re-downloaded.
      try {
        const cached = parseExtensionCatalog(JSON.parse(await readFile(path, "utf8")));
        if (cached.extensions.every(({ origin }) => origin.url === registry && origin.ref === `psx:${registry}`))
          return cached;
      } catch {
        // A missing or corrupt cache cannot establish a compatible release.
      }
      throw new ExtensionRegistryUnavailableError("PSX is unavailable. Check your connection and retry.");
    }
  })();
  inflight.set(key, load);
  return load.finally(() => {
    if (inflight.get(key) === load) inflight.delete(key);
  });
};

export const loadRegistryCatalog = async (registry: string, mode: ExtensionApiMode = legacyExtensionApi) => {
  // Apply current policy after reading so older offline caches follow it too.
  const catalog = await readRegistryCatalog(registry, mode);
  const extensions = catalog.extensions
    .filter((entry) => !isRetiredExtension(entry.extensionId))
    .map((entry) =>
      entry.extensionPack ? { ...entry, ...currentPackDetails(entry.extensionId, entry.extensionPack) } : entry,
    );
  return { ...catalog, extensions };
};
