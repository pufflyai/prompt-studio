import { resolve } from "node:path";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import { parseRegistrySourceRef } from "pstdio-extensions/distribution";

/** Provenance is identical for every namespace; an asserted manifest publisher grants nothing. */
export const verifiedInstallOrigin = (
  source: { kind: "named" | "local"; ref?: string },
  extensionId: string,
  targetPath: string,
) => {
  const registry = parseRegistrySourceRef(source.ref);
  if (source.kind === "named" && registry && canonicalExtensionId(registry.id) === canonicalExtensionId(extensionId))
    return { sourcePath: resolve(targetPath), ref: source.ref! };
};
