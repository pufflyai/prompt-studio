import { existsSync, statSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pst-api-contracts/extension-host";
import { readAcceptedRevision } from "pst-extensions";
import { readPublishedWebview } from "pst-extensions/prepared-cache";
import type { createExtensionService } from "../../services/extension-service";
import { publishAcceptedWebviews } from "./accepted-webview-output";
import { readWebviewBuildSignature } from "./extension-webview-build-cache";
import { classifyWebviewEntry, resolveManagedWebviewPaths, resolveWebviewSourceEntry } from "./extension-webviews";
import { resolvePstHome } from "./install-extension-source";
import type { ProjectExtensionRuntimeCatalog } from "./project-extension-runtime-catalog";
import { webviewFailures } from "./webview-failures";

type InstalledSourceLookup = Pick<ReturnType<typeof createExtensionService>, "getInstalledSourceById">;
type InstalledSource = Awaited<ReturnType<InstalledSourceLookup["getInstalledSourceById"]>>;

export type WebviewBuildError = {
  message: string;
  webviewId: string;
};

export const findWebviewBuildError = async (
  deps: { extensionService: InstalledSourceLookup },
  input: { installedExtensionId: string; webviewId: string },
  selectedSource?: InstalledSource,
): Promise<WebviewBuildError | null> => {
  const source =
    selectedSource === undefined
      ? await deps.extensionService.getInstalledSourceById(input.installedExtensionId)
      : selectedSource;
  return webviewFailures(source?.last_error_json).find((item) => item.webviewId === input.webviewId) ?? null;
};

// A legacy dist directory can survive a failed build. Only a verified
// publication of the adopted view may stand in for a missing live input.
const recoverMissingWebview = async (
  deps: ExtensionWebviewAssetDeps,
  source: InstalledSource,
  error: WebviewBuildError,
) => {
  if (!source) return false;
  const accepted = await readAcceptedRevision(source.source_path, deps.extensionApiMode ?? legacyExtensionApi);
  const view = await deps.extensionRuntimeCatalog.getSourceWebview(source, error.webviewId);
  if (!accepted || !view || !accepted.webviews?.[view.id]) return false;
  const missingManifest =
    error.message.includes("package.json") && !existsSync(join(source.source_path, "package.json"));
  const entry = resolveWebviewSourceEntry(view.entry, source.source_path, accepted.packagePath);
  // The batch compiler names an absolute entry, individual builds a relative one.
  const path = relative(source.source_path, entry).replaceAll("\\", "/");
  const missingEntry = !existsSync(entry) && error.message.replaceAll("\\", "/").includes(path);
  if (!missingManifest && !missingEntry) return false;
  return publishAcceptedWebviews(source, deps.webviewCacheRoot ?? defaultWebviewCacheRoot(), accepted, view.id);
};

export const blockingWebviewError = async (
  deps: ExtensionWebviewAssetDeps,
  source: InstalledSource | undefined,
  webviewId: string,
) => {
  if (!source) return null;
  const error = await findWebviewBuildError(deps, { installedExtensionId: source.id, webviewId }, source);
  if (!error || (await recoverMissingWebview(deps, source, error))) return null;
  return error;
};

export const renderWebviewBuildErrorModule = (error: WebviewBuildError) =>
  `throw new Error(${JSON.stringify(`Extension webview build failed: ${error.message}`)});\n`;

export type ExtensionWebviewAssetDeps = {
  extensionApiMode?: ExtensionApiMode;
  extensionService: InstalledSourceLookup;
  extensionRuntimeCatalog: Pick<ProjectExtensionRuntimeCatalog, "getSourceWebview">;
  webviewCacheRoot?: string;
};

const MIME_TYPES: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "application/javascript",
  ".json": "application/json",
  ".map": "application/json",
  ".mjs": "application/javascript",
  ".otf": "font/otf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain",
  ".webmanifest": "application/manifest+json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const resolveMimeType = (filePath: string) => MIME_TYPES[extname(filePath)] ?? "application/octet-stream";

const safeResolve = (root: string, requestedPath: string) => {
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(resolvedRoot, requestedPath);
  if (resolvedPath !== resolvedRoot && !resolvedPath.startsWith(`${resolvedRoot}${sep}`)) return null;
  return resolvedPath;
};

const defaultWebviewCacheRoot = () => join(resolvePstHome({ env: process.env }), "cache", "extension-webviews");

export const resolveWebviewAssetFile = async (
  deps: ExtensionWebviewAssetDeps,
  input: { assetPath?: string; installedExtensionId: string; webviewId: string },
  selectedSource?: InstalledSource,
) => {
  const source =
    selectedSource === undefined
      ? await deps.extensionService.getInstalledSourceById(input.installedExtensionId)
      : selectedSource;
  if (!source) return null;

  const webview = await deps.extensionRuntimeCatalog.getSourceWebview(source, input.webviewId);
  if (!webview) return null;
  input = { ...input, webviewId: webview.id };

  const classification = classifyWebviewEntry(webview.entry);
  if (classification.kind === "unsupported") return null;

  const requested = input.assetPath?.replace(/^\/+/, "") ?? "";
  const { distDir } = resolveManagedWebviewPaths({
    installedExtensionId: source.id,
    webviewCacheRoot: deps.webviewCacheRoot ?? defaultWebviewCacheRoot(),
    webviewId: input.webviewId,
  });
  const published = readPublishedWebview(distDir);
  const root = published?.distDir ?? distDir;
  const defaultPath = "module.js";
  const filePath = safeResolve(root, requested || defaultPath);
  if (!filePath || !existsSync(filePath)) return null;

  const stat = statSync(filePath);
  if (!stat.isFile()) return null;

  return {
    filePath,
    mimeType: resolveMimeType(filePath),
    revision: published?.revision ?? readWebviewBuildSignature(distDir),
  };
};
