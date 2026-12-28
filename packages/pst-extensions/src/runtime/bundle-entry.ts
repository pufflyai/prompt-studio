import { randomUUID } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { rename } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isPackagedRuntime } from "pst-paths";
import { runPreparationBundle } from "./preparation-command";
import { createExtensionProcessEnvironment } from "./process-environment";
import { type RevisionSnapshot, revisionSnapshotPath } from "./revision-snapshot-path";
import { describeBuildFailure } from "./unresolved-import";

const RUNTIME_BUNDLE_SUFFIX = ".pstdio-runtime-bundle.mjs";
const sourceFilePattern = /\.(?:[cm]js|[jt]sx?)$/;
const javascriptLoaders = new Set<Bun.JavaScriptLoader>(["js", "jsx", "ts", "tsx"]);
const pendingBundles = new Map<string, Promise<string>>();
/** A macro or plugin that never finishes is stopped, so loading the extension fails instead of waiting forever. */
export const bundleLimits = { deadlineMs: 120_000 };

const isInside = (root: string, path: string) => {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

const asJavaScriptLoader = (loader: Bun.Loader) =>
  javascriptLoaders.has(loader as Bun.JavaScriptLoader) ? (loader as Bun.JavaScriptLoader) : "js";

const packageRelativePath = (realPackagePath: string, realPath: string) => {
  const rel = relative(realPackagePath, realPath).replaceAll("\\", "/");
  return rel;
};

const shouldPreserveImportMetaUrl = (relativePath: string) =>
  relativePath !== "node_modules" && !relativePath.startsWith("node_modules/");

const preserveImportMetaUrlPlugin = (packagePath: string) => {
  const realPackagePath = realpathSync(packagePath);

  return {
    name: "pstdio-preserve-extension-import-meta-url",
    setup(build: Bun.PluginBuilder) {
      build.onLoad({ filter: sourceFilePattern }, (args) => {
        const realPath = realpathSync(args.path);
        if (!isInside(realPackagePath, realPath)) return;

        const relativePath = packageRelativePath(realPackagePath, realPath);
        if (!shouldPreserveImportMetaUrl(relativePath)) return;

        const source = readFileSync(args.path, "utf8");
        if (!source.includes("import.meta.url")) return;

        const sourcePath = join(packagePath, relativePath);
        const loader = asJavaScriptLoader(args.loader);
        // Without explicit paths the transpiler declares `__filename` as "input.js". Dependencies of a
        // prepared copy pass through here too, and some locate their own files through `__filename`.
        const transpiler = new Bun.Transpiler({
          define: {
            "import.meta.url": JSON.stringify(pathToFileURL(sourcePath).href),
            __filename: JSON.stringify(sourcePath),
            __dirname: JSON.stringify(dirname(sourcePath)),
          },
          loader,
          target: "bun",
          // The transpiler otherwise leaves out the import that its JSX calls need.
          autoImportJSX: true,
          tsconfig: { compilerOptions: { jsx: "react-jsx" } },
        });

        return { contents: transpiler.transformSync(source, loader), loader: "js" as const };
      });
    },
  };
};

const frozenAbsoluteImportsPlugin = (snapshot: RevisionSnapshot) => ({
  name: "pstdio-freeze-absolute-imports",
  setup(build: Bun.PluginBuilder) {
    build.onResolve({ filter: /^(?:file:|\/|[A-Za-z]:[\\/]|\\\\)/ }, (args) => {
      const path = args.path.startsWith("file:") ? fileURLToPath(args.path) : args.path;
      if (!isAbsolute(path) || isInside(snapshot.root, path)) return;
      return { path: revisionSnapshotPath(snapshot, Bun.resolveSync(path, args.resolveDir)) };
    });
  },
});

// Bundling gives development and compiled hosts the same dependency resolution. Host source
// conditions must not select files omitted from published packages, and compiled Bun cannot
// resolve an externally imported module's node_modules. Dependencies are treated uniformly.
export interface BundleJob {
  entryPath: string;
  /** The folder being bundled: its package.json explains imports that cannot be resolved. */
  packagePath: string;
  outDir: string;
  bundlePath: string;
  preserveRoot: string;
  snapshot?: RevisionSnapshot;
}

/** Runs in the bundler child. Bun evaluates macros while it builds, so this never runs in the host. */
export const buildEntryHere = async ({
  entryPath,
  packagePath,
  outDir,
  bundlePath,
  preserveRoot,
  snapshot,
}: BundleJob) => {
  const result = await Bun.build({
    entrypoints: [entryPath],
    target: "bun",
    throw: false,
    outdir: outDir,
    // Bun uses entry naming for both JS and incidental CSS. Preserve their extensions
    // while building, then move only the JS entry to our stable cached module path. Each build
    // writes its own name, so another process building the same copy never publishes a partial file.
    naming: `[name].${process.pid}-${randomUUID()}.pstdio-runtime-bundle.[ext]`,
    plugins: [preserveImportMetaUrlPlugin(preserveRoot), ...(snapshot ? [frozenAbsoluteImportsPlugin(snapshot)] : [])],
  });

  if (!result.success) throw new Error(describeBuildFailure(entryPath, packagePath, result.logs, snapshot));

  const entry = result.outputs.find((output) => output.kind === "entry-point" && extname(output.path) === ".js");
  if (!entry) throw new Error(`Extension bundle did not emit a JavaScript entry: ${entryPath}`);
  await rename(entry.path, bundlePath);
  return bundlePath;
};

const bundlerCommand = () =>
  isPackagedRuntime()
    ? [process.execPath, "extension-bundler"]
    : [process.execPath, "--no-env-file", fileURLToPath(new URL("./bundle-entry.entry.ts", import.meta.url))];

// Macros in an extension or its dependencies run during the build. The child gets the
// extension's allowlisted environment and an empty working folder, never the host's secrets.
const buildEntry = async (job: BundleJob) => {
  if (await Bun.file(job.bundlePath).exists()) return job.bundlePath;
  const deadlineMs = bundleLimits.deadlineMs;
  const { exitCode, stderr, outcome, timedOut } = await runPreparationBundle({
    argv: bundlerCommand(),
    env: createExtensionProcessEnvironment(),
    stdin: JSON.stringify(job),
    deadlineMs,
  });
  if (timedOut) throw new Error(`Bundling ${job.entryPath} did not finish within ${deadlineMs / 1000} s.`);
  if (!outcome?.ok)
    throw new Error(outcome?.error ?? (stderr.trim() || `Extension bundler exited (${exitCode}) without a result.`));
  return job.bundlePath;
};

export const bundleEntry = (entryPath: string, packagePath: string, outDir: string, snapshot?: RevisionSnapshot) => {
  const bundlePath = join(outDir, `${basename(entryPath, extname(entryPath))}${RUNTIME_BUNDLE_SUFFIX}`);
  const pending = pendingBundles.get(bundlePath);
  if (pending) return pending;

  // A build can expose its output before it finishes. Join the pending build before checking
  // the cache, so another loader cannot import an unfinished bundle.
  const job = { entryPath, packagePath, outDir, bundlePath, preserveRoot: snapshot?.root ?? packagePath, snapshot };
  const build = buildEntry(job).finally(() => {
    pendingBundles.delete(bundlePath);
  });
  pendingBundles.set(bundlePath, build);
  return build;
};
