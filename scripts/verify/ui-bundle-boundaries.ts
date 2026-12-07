import { resolve } from "node:path";

const isLegacyUi = (path: string) => /(?:^|[\\/])@(?:chakra-ui|ark-ui|zag-js)[\\/]/.test(path);
const packageRoot = resolve("node_modules/@pstdio/ui");
const manifest = await Bun.file(resolve(packageRoot, "package.json")).json();
const dependencies = [manifest.dependencies, manifest.peerDependencies, manifest.optionalDependencies].flatMap(
  (group) => Object.keys(group ?? {}),
);
const legacyDependencies = dependencies.filter(isLegacyUi);
if (legacyDependencies.length)
  throw new Error(`The published UI declares legacy dependencies: ${legacyDependencies.join(", ")}`);

const scanner = new Bun.Transpiler({ loader: "js" });
for await (const file of new Bun.Glob("dist/**/*.js").scan({ cwd: packageRoot })) {
  const source = await Bun.file(resolve(packageRoot, file)).text();
  const legacyImports = scanner
    .scanImports(source)
    .map(({ path }) => path)
    .filter(isLegacyUi);
  if (legacyImports.length) throw new Error(`${file} imports legacy dependencies: ${legacyImports.join(", ")}`);
}
console.log("Verified the published UI manifest and all built entries exclude Chakra, Ark, and Zag imports.");

// Run against a fresh package consumer so this also checks the published chunks and styles.
const result = await Bun.build({
  entrypoints: [resolve("node_modules/@pstdio/ui/dist/index.js")],
  target: "browser",
  packages: "external",
  metafile: true,
});
if (!result.success) throw new AggregateError(result.logs, "Could not bundle the published UI root entry");
const sources = (
  await Promise.all(
    Object.keys(result.metafile!.inputs).map(async (input) => {
      const map = Bun.file(resolve(`${input}.map`));
      return (await map.exists()) ? ((await map.json()).sources as string[]) : [];
    }),
  )
).flat();
if (!sources.length) throw new Error("Published UI source maps are missing");
const optional = sources.filter((path) =>
  /\/(canvas|dependency-timeline|charts|dashboard-renderer)(\/|\.ts)/.test(path),
);
if (optional.length) throw new Error(`The UI root entry includes optional modules: ${optional.join(", ")}`);
console.log("Verified the published UI root excludes optional Canvas, timeline, chart, and dashboard code and styles.");

const workbench = await Bun.build({
  entrypoints: [resolve("node_modules/@pstdio/ui/dist/workbench.js")],
  target: "browser",
  metafile: true,
});
if (!workbench.success) throw new AggregateError(workbench.logs, "Could not bundle the published Workbench entry");
const legacy = Object.keys(workbench.metafile!.inputs).filter(isLegacyUi);
if (legacy.length) throw new Error(`The published Workbench includes legacy UI dependencies: ${legacy.join(", ")}`);
console.log("Verified the published Workbench browser bundle resolves without Chakra, Ark, or Zag.");
