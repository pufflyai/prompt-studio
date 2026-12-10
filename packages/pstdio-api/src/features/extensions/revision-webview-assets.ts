import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { readPublishedWebviewRevision } from "pstdio-extensions/prepared-cache";
import { withFileMutationLock } from "pstdio-paths";
import { resolveWebviewAssetFile } from "./extension-webview-assets";
import { classifyWebviewEntry, resolveManagedWebviewPaths } from "./extension-webviews";

type Deps = Parameters<typeof resolveWebviewAssetFile>[0];
type Input = Parameters<typeof resolveWebviewAssetFile>[1] & { revision: string };
const revisionKey = (revision: string) => createHash("sha256").update(revision).digest("hex");

const pruneRetainedRevisions = (directory: string) => {
  const parent = dirname(directory);
  const candidates = readdirSync(parent)
    .filter((name) => /^[a-f0-9]{64}$/.test(name))
    .map((name) => ({ path: join(parent, name), time: statSync(join(parent, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time);
  const other = candidates.filter((entry) => entry.path !== directory);
  for (const [index, entry] of other.entries())
    if (index >= 2 || Date.now() - entry.time > 7 * 24 * 60 * 60 * 1000)
      rmSync(entry.path, { recursive: true, force: true });
};

/** A published revision owns its bytes even if a replacement is published during a chunk import. */
export const resolveRevisionWebviewAsset = async (deps: Deps, input: Input, repair?: () => Promise<void>) => {
  const source = await deps.extensionService.getInstalledSourceById(input.installedExtensionId);
  if (!source) return null;
  const webview = await deps.extensionRuntimeCatalog.getSourceWebview(source, input.webviewId);
  if (!webview || classifyWebviewEntry(webview.entry).kind !== "managed") return null;
  input = { ...input, webviewId: webview.id };
  const { distDir } = resolveManagedWebviewPaths({
    ...input,
    webviewCacheRoot:
      deps.webviewCacheRoot ?? join((await import("pstdio-paths")).resolvePstdioHome(), "cache", "extension-webviews"),
  });
  const directory = join(distDir, "..", "retained", revisionKey(input.revision));
  if (!existsSync(join(directory, "module.js"))) {
    let current = await resolveWebviewAssetFile(deps, { ...input, assetPath: "module.js" }, source);
    if (!current && repair && readPublishedWebviewRevision(distDir) === input.revision) {
      await repair();
      current = await resolveWebviewAssetFile(deps, { ...input, assetPath: "module.js" }, source);
    }
    if (!current || current.revision !== input.revision) return null;
    mkdirSync(join(directory, ".."), { recursive: true });
    withFileMutationLock(directory, () => {
      if (existsSync(join(directory, "module.js"))) return;
      const stage = `${directory}.staging-${crypto.randomUUID()}`;
      try {
        // Copy immutable accepted output, never the source tree or arbitrary install files.
        cpSync(dirname(current.filePath), stage, { recursive: true });
        renameSync(stage, directory);
        pruneRetainedRevisions(directory);
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }
    });
  }
  const filePath = resolve(directory, input.assetPath || "module.js");
  if (!filePath.startsWith(`${resolve(directory)}${sep}`) || !existsSync(filePath) || !statSync(filePath).isFile())
    return null;
  // Read only within the pinned directory; the resolver above provides the MIME mapping.
  const extension = filePath.split(".").at(-1);
  const mimeType =
    (
      {
        js: "application/javascript",
        mjs: "application/javascript",
        css: "text/css",
        json: "application/json",
        svg: "image/svg+xml",
        png: "image/png",
        woff: "font/woff",
        woff2: "font/woff2",
        ttf: "font/ttf",
        map: "application/json",
      } as Record<string, string>
    )[extension ?? ""] ?? "application/octet-stream";
  return { filePath, mimeType, revision: input.revision };
};
