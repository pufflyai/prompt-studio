import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { collectRevisionDependencies, hashRevisionSource } from "pstdio-extensions/revision-dependencies";

// A release ships its packages in the bundle. Only look for editable installs
// between each importer and the extension root, never in the enclosing project.
const hasNestedDependencies = (root: string, entries: string[]) => {
  const checked = new Set([root]);
  for (const entry of entries) {
    for (let directory = dirname(entry); !checked.has(directory); directory = dirname(directory)) {
      if (existsSync(join(directory, "node_modules"))) return true;
      checked.add(directory);
    }
  }
  return false;
};

export const matchesPreparedReleaseSource = (input: { sourcePath: string; packagePath: string }) => {
  try {
    const source = realpathSync(input.sourcePath);
    if (existsSync(join(source, "node_modules"))) return false;
    const entries: string[] = [];
    const sourceHash = hashRevisionSource(source, (path) => {
      // Include every possible script/CSS entry, including frontend-only package assets.
      if (/\.(?:[cm]?[jt]sx?|css)$/.test(path) && path !== ".pstdio-release-runtime.mjs")
        entries.push(join(source, path));
      return true;
    });
    if (hasNestedDependencies(source, entries)) return false;
    const dependencies = collectRevisionDependencies(source, {
      entryPaths: entries.length ? entries : undefined,
      target: "browser",
      packages: "external",
    });
    const insideSource = (path: string) => {
      const rel = relative(source, path);
      return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
    };
    if (
      dependencies.size !== 1 ||
      [...dependencies.get(source)!.files].some((path) => !insideSource(resolve(source, path))) ||
      [...dependencies.compilerInputs].some(([path, input]) => {
        if (!insideSource(path) || input.opaque) return true;
        // Alias targets can disappear, leaving no resolved owner in the graph.
        // Keep canonical validation for configured aliases, including inherited ones.
        const config = Bun.JSON5.parse(input.contents.toString()) as { compilerOptions?: unknown };
        const options = config.compilerOptions;
        return !!options && typeof options === "object" && ("baseUrl" in options || "paths" in options);
      })
    )
      return false;
    return sourceHash === hashRevisionSource(input.packagePath, (path) => path !== ".pstdio-release-runtime.mjs");
  } catch {
    return false;
  }
};
