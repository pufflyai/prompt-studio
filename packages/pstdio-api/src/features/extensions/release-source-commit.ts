import { isPackagedRuntime } from "pstdio-paths";
import { type GitExtensionOrigin, packagedExtensionCatalog } from "./extension-catalog";

declare const PSTDIO_BUILD_EXTENSION_SOURCE_COMMIT: string | undefined;
export const packagedSourceCommit = () => {
  if (!isPackagedRuntime()) return;
  if (
    typeof PSTDIO_BUILD_EXTENSION_SOURCE_COMMIT !== "string" ||
    !/^[0-9a-f]{40}$/.test(PSTDIO_BUILD_EXTENSION_SOURCE_COMMIT)
  )
    throw new Error("Packaged host is missing its extension source commit.");
  return PSTDIO_BUILD_EXTENSION_SOURCE_COMMIT;
};

export const expectedSourceCommit = (origin: Pick<GitExtensionOrigin, "url" | "path" | "ref">) => {
  if (/^[0-9a-f]{40}$/.test(origin.ref)) return origin.ref;
  if (origin.ref !== "{hostRelease}") return;
  if (
    packagedExtensionCatalog.extensions.some(
      (entry) =>
        entry.origin.ref === "{hostRelease}" && entry.origin.url === origin.url && entry.origin.path === origin.path,
    )
  )
    return packagedSourceCommit();
};

export const verifySourceCommit = (actual: string, expected: string | undefined) => {
  if (expected !== undefined && actual !== expected)
    throw new Error("Extension source commit differs from the trusted release commit.");
};
