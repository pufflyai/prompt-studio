import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import {
  type ExtensionCatalog,
  type ExtensionCatalogEntry,
  parseExtensionCatalog,
} from "pstdio-extensions/distribution";
import { loadSignedCatalog } from "./signed-catalog-cache";

export {
  type ExtensionCatalog,
  type ExtensionCatalogEntry,
  type GitExtensionOrigin,
  parseExtensionCatalog,
} from "pstdio-extensions/distribution";

import { matchesExtensionInstallName } from "pstdio-api-contracts/extension-host";
import { expandHomePath, resolvePstdioHome } from "pstdio-paths";
import packagedCatalogData from "../../../files/extension-catalog.json";

const parseCatalogText = (text: string) => parseExtensionCatalog(JSON.parse(text) as unknown);

export const packagedExtensionCatalog = parseExtensionCatalog(packagedCatalogData);

/** Where a source checkout of Prompt Studio keeps a catalog extension. A packaged host has none. */
export const hostCheckoutPath = (entry: ExtensionCatalogEntry) =>
  join(import.meta.dirname, "../../../../../", entry.origin.path);

const writeAtomic = async (path: string, content: string) => {
  await mkdir(dirname(path), { recursive: true });
  const tempPath = `${path}.${crypto.randomUUID()}.tmp`;
  await writeFile(tempPath, content, "utf8");
  await rename(tempPath, path);
};

const readCachedCatalog = async (cachePath: string) => parseCatalogText(await readFile(cachePath, "utf8"));

interface LoadExtensionCatalogInput {
  env?: Record<string, string | undefined>;
  signedFetch?: (url: string, init: RequestInit) => Promise<Response>;
  fetch?: (url: string) => Promise<Pick<Response, "ok" | "status" | "text">>;
  pstdioHome?: string;
}

let warnedLegacy = false;
export const loadExtensionCatalog = async (input: LoadExtensionCatalogInput = {}) => {
  const env = input.env ?? process.env;
  const configured = env.PSTDIO_EXTENSION_CATALOG?.trim();
  const signed = env.PSTDIO_SIGNED_EXTENSION_CATALOG?.trim();
  if (signed && configured) throw new Error("Choose one extension catalog selector.");
  if (signed)
    return loadSignedCatalog(
      signed,
      env.PSTDIO_EXTENSION_CATALOG_TRUST_FILE,
      input.pstdioHome ?? resolvePstdioHome({ env }),
      input.signedFetch,
    );
  if (!configured) return packagedExtensionCatalog;
  if (!warnedLegacy) {
    warnedLegacy = true;
    console.warn("PSTDIO_EXTENSION_CATALOG is deprecated. Use a signed catalog for remote sources.");
  }

  const pstdioHome = input.pstdioHome ?? resolvePstdioHome({ env });
  const cacheName = createHash("sha256").update(configured).digest("hex");
  const cachePath = join(pstdioHome, "cache", "extension-catalog", `${cacheName}.json`);
  if (configured.startsWith("https://")) {
    try {
      const response = await (input.fetch ?? globalThis.fetch)(configured);
      if (!response.ok) throw new Error(`Catalog request failed with status ${response.status}`);
      const text = await response.text();
      const catalog = parseCatalogText(text);
      await writeAtomic(cachePath, text);
      return catalog;
    } catch (error) {
      try {
        return await readCachedCatalog(cachePath);
      } catch {
        throw error;
      }
    }
  }

  if (configured.includes("://")) {
    throw new Error("PSTDIO_EXTENSION_CATALOG accepts only local paths or https URLs");
  }
  const home = env.HOME?.trim();
  const expanded = expandHomePath(configured, home);
  const path = isAbsolute(expanded) ? expanded : resolve(expanded);
  return parseCatalogText(await readFile(path, "utf8"));
};

// One load per configured catalog source, so policy checks do not fetch a remote catalog each time.
const catalogPromises = new Map<string, Promise<ExtensionCatalog>>();

export const hasConfiguredExtensionCatalog = () =>
  Boolean(process.env.PSTDIO_EXTENSION_CATALOG?.trim() || process.env.PSTDIO_SIGNED_EXTENSION_CATALOG?.trim());

export const getExtensionCatalog = () => {
  if (process.env.PSTDIO_SIGNED_EXTENSION_CATALOG?.trim()) return loadExtensionCatalog();
  const key = process.env.PSTDIO_EXTENSION_CATALOG?.trim() ?? "";
  const cached = catalogPromises.get(key);
  if (cached) return cached;
  const loaded = loadExtensionCatalog();
  catalogPromises.set(key, loaded);
  // A failed load is retried on the next read instead of failing until restart.
  loaded.catch(() => {
    if (catalogPromises.get(key) === loaded) catalogPromises.delete(key);
  });
  return loaded;
};

export class ExtensionNotInCatalogError extends Error {
  constructor(installName: string) {
    super(
      `Extension "${installName}" is not in the extension catalog. Check the name, or install the extension from its folder path.`,
    );
    this.name = "ExtensionNotInCatalogError";
  }
}

export const selectExtensionCatalogEntry = (catalog: ExtensionCatalog, installName: string) => {
  const matches = catalog.extensions.filter((entry) =>
    matchesExtensionInstallName(
      {
        ...entry,
        extensionId: entry.extensionId ?? `${entry.publisher}.${entry.installName}`,
      },
      installName,
    ),
  );
  if (matches.length > 1)
    throw new Error(`Extension install name is ambiguous: ${installName}. Use its publisher-qualified ID.`);
  return matches[0];
};

export const findExtensionCatalogEntry = async (installName: string) =>
  selectExtensionCatalogEntry(await getExtensionCatalog(), installName);

// Older projects did not advertise their data owners. The bundled catalog enumerates
// first-party owners without installing any packages or running their code.
export const legacyCloudOwners = packagedExtensionCatalog.extensions.flatMap(({ extensionId }) => extensionId ?? []);
