import { MAX_EXTENSION_ICON_BYTES } from "pstdio-extensions";
import type { ExtensionCatalogEntry } from "./extension-catalog";

/** Catalog icons are public display metadata, never host filesystem paths. */
export const resolveCatalogIcon = async (entry: ExtensionCatalogEntry) => {
  const { icon } = entry;
  if (entry.origin.kind === "registry" && icon?.startsWith(`${entry.origin.url.replace(/\/$/, "")}/api/`)) {
    try {
      const response = await fetch(icon, { signal: AbortSignal.timeout(10_000), redirect: "error" });
      if (!response.ok || response.headers.get("content-type") !== "image/svg+xml" || !response.body) return undefined;
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > MAX_EXTENSION_ICON_BYTES) {
          return undefined;
        }
        chunks.push(chunk);
      }
      return `data:image/svg+xml;base64,${Buffer.concat(chunks).toString("base64")}`;
    } catch {
      return undefined;
    }
  }
  return icon?.startsWith("./") ? undefined : icon;
};
