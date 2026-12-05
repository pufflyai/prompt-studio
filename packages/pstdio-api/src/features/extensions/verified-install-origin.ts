import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { PreparedExtensionRevision } from "pstdio-extensions";
import { parseRegistrySourceRef } from "pstdio-extensions/distribution";
import { parseExtensionSourceRef } from "../../services/extension-source-ref";
import { hostCheckoutPath, packagedExtensionCatalog } from "./extension-catalog";
import type { InstallExtensionSourceInput } from "./install-extension-source-types";
import { expectedSourceCommit } from "./release-source-commit";

export const sameSourcePath = (left: string, right: string) => {
  try {
    return realpathSync(left) === realpathSync(right);
  } catch {
    return false;
  }
};

export const firstPartyCatalogEntry = (extensionId: string) => {
  const id = canonicalExtensionId(extensionId);
  if (!id.startsWith("pstdio.")) return;
  return packagedExtensionCatalog.extensions.find((entry) => entry.extensionId === id);
};

/** Recorded only for bytes the installer obtained from the selected catalog or host checkout. */
export const verifiedInstallOrigin = (
  input: Pick<InstallExtensionSourceInput, "hostReleaseRef" | "originSource" | "ref">,
  source: { kind: "named" | "local"; path: string; ref?: string; gitRef?: string },
  extensionId: string,
  targetPath: string,
): PreparedExtensionRevision["verifiedInstall"] => {
  const entry = firstPartyCatalogEntry(extensionId);
  if (!entry) return;
  const sourcePath = resolve(targetPath);
  if (source.kind === "local") {
    if (sameSourcePath(source.path, hostCheckoutPath(entry))) return { sourcePath, ref: null };
    return;
  }
  if (!source.ref) return;
  const registry = parseRegistrySourceRef(source.ref);
  if (registry?.id === entry.extensionId) return { sourcePath, ref: source.ref };
  if (input.originSource?.kind === "git" || (input.ref && !input.originSource)) return;
  const git = parseExtensionSourceRef(source.ref);
  if (git?.url !== entry.origin.url || git.path !== entry.origin.path) return;
  // Only the packaged catalog's release selection attests to publisher code.
  const releaseRef = entry.origin.ref === "{hostRelease}" ? input.hostReleaseRef : entry.origin.ref;
  const expected = expectedSourceCommit(entry.origin);
  if (expected && git.commit !== expected) return;
  if (releaseRef && source.gitRef === releaseRef) return { sourcePath, ref: source.ref };
};
