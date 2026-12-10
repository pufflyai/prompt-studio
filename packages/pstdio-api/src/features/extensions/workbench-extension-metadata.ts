import { existsSync } from "node:fs";
import { join } from "node:path";
import type { WorkbenchExtensionMetadata } from "pstdio-api-contracts";
import type { PackageAssetDescriptor } from "pstdio-api-contracts/extension-kernel";
import type { ExtensionRuntime } from "pstdio-extensions";
import { readPublishedWebview } from "pstdio-extensions/prepared-cache";
import { createWorkbenchExtensionMetadata, type ResolveWorkbenchExtensionWebview } from "pstdio-extensions/workbench";
import type { ExtensionWebviewUrlIssuer } from "./extension-webview-access";
import { readWebviewBuildSignature } from "./extension-webview-build-cache";
import { classifyWebviewEntry, resolveManagedWebviewPaths } from "./extension-webviews";

type ExtensionIdMap = Map<string, string>;
type InstallNameMap = Map<string, string>;
type ExtensionWebviewRecord = Extract<
  WorkbenchExtensionMetadata["views"][number]["body"],
  { kind: "webview" }
>["webview"];

interface WebviewAssets {
  urlIssuer?: ExtensionWebviewUrlIssuer;
  installedExtensionIdsByExtensionId?: ExtensionIdMap;
  webviewCacheRoot: string;
}

const createResolveWebview = (assets: WebviewAssets): ResolveWorkbenchExtensionWebview => {
  return ({ extensionId, id, webview }) => {
    const classification = classifyWebviewEntry(webview.entry as PackageAssetDescriptor);
    if (classification.kind !== "managed") return null;

    // Assets are built and served per installed source. An extension that is not installed
    // yet (a marketplace preview) still lists its views, but has nothing to serve.
    const installedExtensionId = assets.installedExtensionIdsByExtensionId?.get(extensionId);
    if (!installedExtensionId || !assets.urlIssuer)
      return { ...webview, runtimeUrl: "", moduleUrl: "" } as ExtensionWebviewRecord;

    const { distDir } = resolveManagedWebviewPaths({
      installedExtensionId,
      webviewCacheRoot: assets.webviewCacheRoot,
      webviewId: id,
    });
    const published = readPublishedWebview(distDir);
    // Only actual published bytes have an immutable view revision. Installed source
    // revisions cannot identify a bundle; first use must still prepare missing output.
    const assetRevision = existsSync(join(published?.distDir ?? distDir, "module.js"))
      ? (published?.revision ?? readWebviewBuildSignature(distDir))
      : null;
    const scope = { installedExtensionId, webviewId: id };
    return {
      ...webview,
      runtimeUrl: assets.urlIssuer.runtimeUrl(scope, assetRevision),
      moduleUrl: assets.urlIssuer.assetUrl(scope, "module.js", assetRevision),
      styles: [assets.urlIssuer.stylesheetUrl(scope, assetRevision)],
    } as ExtensionWebviewRecord;
  };
};

export interface BuildWorkbenchExtensionMetadataInput {
  runtime: ExtensionRuntime;
  webviewUrlIssuer?: ExtensionWebviewUrlIssuer;
  extensionInstanceIdsByExtensionId?: ExtensionIdMap;
  /** Maps an extensionId to its installed source row; webview asset URLs and build caches belong to that row. */
  installedExtensionIdsByExtensionId?: ExtensionIdMap;
  installNamesByExtensionId: InstallNameMap;
  /** Root cache directory the build manager writes built webview assets into. */
  webviewCacheRoot: string;
}

export const buildWorkbenchExtensionMetadata = (
  input: BuildWorkbenchExtensionMetadataInput,
): WorkbenchExtensionMetadata => {
  const metadata = createWorkbenchExtensionMetadata({
    runtime: input.runtime,
    resolveWebview: createResolveWebview({
      installedExtensionIdsByExtensionId: input.installedExtensionIdsByExtensionId,
      urlIssuer: input.webviewUrlIssuer,
      webviewCacheRoot: input.webviewCacheRoot,
    }),
  });

  return {
    ...metadata,
    extensions: metadata.extensions.map((extension) => ({
      ...extension,
      extensionInstanceId: input.extensionInstanceIdsByExtensionId?.get(extension.id),
      installedExtensionId: input.installedExtensionIdsByExtensionId?.get(extension.id),
      installName: input.installNamesByExtensionId.get(extension.id),
    })),
  };
};
