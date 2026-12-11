import { isAbsolute, relative } from "node:path";
import type { ExtensionsCheckResponse } from "pstdio-api-contracts";
import type { ExtensionRuntime } from "pstdio-extensions";
import { addDiagnostic } from "./extension-diagnostics";
import type { ProjectExtensionRuntimeCatalog } from "./project-extension-runtime-catalog";
import { resolveEnabledSourceForRecord } from "./project-extension-runtime-snapshot";

export const runtimeContributionDiagnostics = (
  catalog: ProjectExtensionRuntimeCatalog,
  projectId: string,
  runtime: ExtensionRuntime,
) =>
  catalog
    .readContributionDiagnostics(projectId)
    .filter((diagnostic) =>
      runtime.extensions.some(
        (source) => source.id === diagnostic.extensionId && source.sourcePath === diagnostic.sourcePath,
      ),
    );

/** Dynamic content feedback belongs to the admitted project, not to the check worker's fresh source graph. */
export const addRootContributionDiagnostics = (
  catalog: ProjectExtensionRuntimeCatalog,
  projectId: string,
  check: ExtensionsCheckResponse,
) => {
  const snapshot = catalog.readPublishedSnapshot(projectId);
  if (!snapshot) return check;
  for (const diagnostic of runtimeContributionDiagnostics(catalog, projectId, snapshot.runtime)) {
    const source =
      diagnostic.sourcePath &&
      resolveEnabledSourceForRecord(diagnostic.sourcePath, snapshot.enabledSources, snapshot.runtime.extensions);
    if (!source) continue;
    const path = relative(check.extensionsRoot, source.installedSource.source_path);
    if (path === "" || (!path.startsWith("..") && !isAbsolute(path))) addDiagnostic(check, diagnostic);
  }
  return check;
};
