import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import {
  createRegistryClient,
  type ExtensionCatalog,
  type ExtensionCatalogEntry,
  parseExtensionCatalog,
} from "pstdio-extensions/distribution";
import { resolvePstdioHome } from "pstdio-paths";

const catalogEntry = (
  registry: string,
  item: { id: string; displayName: string; description: string; icon?: string | null; extensionPack?: string[] | null },
  recommendations: ExtensionCatalog,
) => {
  const previous = recommendations.extensions.find((entry) => entry.extensionId === item.id);
  return {
    installName: previous?.installName ?? item.id,
    extensionId: item.id,
    publisher: item.id.split(".")[0],
    displayName: item.displayName.trim() || item.id,
    description: item.description,
    ...(item.extensionPack ? { extensionPack: item.extensionPack } : {}),
    ...(item.icon && {
      icon: item.icon.startsWith("./api/") ? new URL(item.icon, `${registry.replace(/\/$/, "")}/`).href : item.icon,
    }),
    default: previous?.default ?? false,
    listed: previous?.listed,
    origin: { kind: "registry" as const, url: registry, path: item.id, ref: `psx:${registry}` },
  };
};

const inflight = new Map<string, Promise<ExtensionCatalog>>();
export const loadRegistryCatalog = (
  registry: string,
  recommendations: ExtensionCatalog,
  mode: ExtensionApiMode = legacyExtensionApi,
) => {
  const key = JSON.stringify([registry, mode.apiVersion]);
  const active = inflight.get(key);
  if (active) return active;
  const load = (async () => {
    const directory = join(resolvePstdioHome(), "cache", "registry-catalog");
    const path = join(directory, `${createHash("sha256").update(key).digest("hex")}.json`);
    try {
      const client = createRegistryClient(registry);
      const entries: ExtensionCatalogEntry[] = [];
      const cursors = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await client.catalog(cursor, undefined, mode.apiVersion);
        entries.push(...page.items.map((item) => catalogEntry(registry, item, recommendations)));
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
        return parseExtensionCatalog(JSON.parse(await readFile(path, "utf8")));
      } catch {
        return recommendations;
      }
    }
  })();
  inflight.set(key, load);
  void load.finally(() => {
    if (inflight.get(key) === load) inflight.delete(key);
  });
  return load;
};
