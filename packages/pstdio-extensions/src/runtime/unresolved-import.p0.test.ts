import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { bundleEntry } from "./bundle-entry";
import { revisionSnapshot, revisionSnapshotLocation, revisionSnapshotSource } from "./revision-snapshot-path";
import { classifyUnresolvedImport, describeBuildFailure } from "./unresolved-import";

const withFolder = async (run: (root: string, write: (path: string, content: string) => string) => unknown) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "extension-unresolved-")));
  const write = (path: string, content: string) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    return file;
  };
  try {
    await run(root, write);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const manifest = (fields: Record<string, unknown> = {}) => JSON.stringify({ name: "fixture", ...fields });
const sdk = { "@pstdio/sdk": "1.0.0" };
const classify = (packageRoot: string, file: string, specifier = "@pstdio/sdk/extensions") =>
  classifyUnresolvedImport({ specifier, file, packageRoot });

test("a failed bundle explains a missing package once, without the cache path or bun install advice", async () => {
  await withFolder(async (root, write) => {
    write("package.json", manifest({ dependencies: sdk }));
    write("a.ts", 'export { x } from "@pstdio/sdk/extensions";');
    write("b.ts", 'export { y } from "@pstdio/sdk";');
    const entry = write("extension.ts", 'export * from "./a.ts";\nexport * from "./b.ts";\nexport default {};');
    let message = "";
    try {
      await bundleEntry(entry, root, join(root, "out"));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    // Two files and two subpaths of one missing package make one explanation.
    expect(message).toContain('"@pstdio/sdk');
    expect(message.split('"@pstdio/sdk')).toHaveLength(2);
    expect(message).not.toContain("bun install");
    expect(message).not.toContain(root);
  });
});

test("a missing package is explained by where package.json declares it", async () => {
  await withFolder((root, write) => {
    const entry = join(root, "extension.ts");
    const missing = (declaredIn?: "dependencies" | "devDependencies" | "optionalDependencies") => ({
      kind: "not-installed" as const,
      name: "@pstdio/sdk",
      declaredIn,
    });
    write("package.json", manifest());
    expect(classify(root, entry)).toEqual(missing());
    write("package.json", manifest({ devDependencies: sdk }));
    expect(classify(root, entry)).toEqual(missing("devDependencies"));
    write("package.json", manifest({ optionalDependencies: sdk, dependencies: null }));
    expect(classify(root, entry)).toEqual(missing("optionalDependencies"));
    write("package.json", manifest({ dependencies: sdk }));
    // A nested manifest that only sets the module type does not replace the extension's dependencies.
    write("src/package.json", '{"type":"module"}');
    expect(classify(root, join(root, "src", "extension.ts"))).toEqual(missing("dependencies"));
  });
});

test("an installed package that cannot provide the import is not reported as missing", async () => {
  await withFolder((root, write) => {
    // Installed only as another package's dependency, so package.json does not list it.
    write("package.json", manifest());
    write("node_modules/zod/package.json", '{"name":"zod"}');
    expect(classify(root, join(root, "extension.ts"), "zod/v9")).toEqual({ kind: "unresolvable", name: "zod" });
  });
});

test("specifiers that cannot name a package, and self-references, are left to the bundler's message", async () => {
  await withFolder((root, write) => {
    const entry = join(root, "extension.ts");
    write("package.json", manifest());
    for (const specifier of ["@/missing", "#lib/missing", "~/missing", "fixture/missing"])
      expect(classify(root, entry, specifier)).toBeUndefined();
    expect(classify(root, entry, "./missing.ts")).toEqual({ kind: "missing-file" });
  });
});

test("a dependency's own missing import is attributed to the dependency by name", async () => {
  await withFolder((root, write) => {
    write("package.json", manifest({ dependencies: { outer: "1.0.0" } }));
    write("node_modules/outer/package.json", '{"name":"outer"}');
    write("node_modules/outer/dist/esm/package.json", '{"type":"module"}');
    const file = write("node_modules/outer/dist/esm/index.js", 'import "inner";');
    expect(classify(root, file, "inner")).toEqual({ kind: "not-installed", name: "inner", neededBy: "outer" });
  });
});

test("a package installed beside the extension but absent from its prepared copy is blamed on the copy", async () => {
  await withFolder((temp, write) => {
    // A workspace layout: the extension's dependencies are hoisted to the folder above it.
    write("mono/ext/package.json", manifest({ dependencies: { outer: "1.0.0" } }));
    write("mono/node_modules/outer/package.json", '{"name":"outer"}');
    write("mono/node_modules/inner/package.json", '{"name":"inner"}');
    const inner = write("mono/node_modules/inner/index.js", "export {};");
    const source = join(temp, "mono", "ext");
    const snapshot = revisionSnapshot(join(temp, "cache"), [source, join(temp, "mono", "node_modules", "outer")]);
    const copy = revisionSnapshotLocation(snapshot, source);
    const copyOuter = revisionSnapshotLocation(snapshot, join(temp, "mono", "node_modules", "outer"));
    mkdirSync(copy, { recursive: true });
    writeFileSync(join(copy, "package.json"), manifest({ dependencies: { outer: "1.0.0" } }));
    mkdirSync(copyOuter, { recursive: true });
    writeFileSync(join(copyOuter, "package.json"), '{"name":"outer"}');
    const outerFile = join(copyOuter, "index.js");
    const sourceOf = (path: string) => revisionSnapshotSource(snapshot, path);

    expect(classifyUnresolvedImport({ specifier: "inner", file: outerFile, packageRoot: copy })).toMatchObject({
      kind: "not-installed",
    });
    expect(classifyUnresolvedImport({ specifier: "inner", file: outerFile, packageRoot: copy, sourceOf })).toEqual({
      kind: "not-copied",
      original: inner,
    });
  });
});

test("files lost from a prepared copy are reported by their original place, not the cache path", async () => {
  await withFolder(async (temp, write) => {
    const source = join(temp, "ext");
    write("ext/package.json", manifest({ dependencies: { dep: "1.0.0" } }));
    const helper = write("ext/lib/helper.ts", "export const helper = 1;");
    write("ext/node_modules/dep/package.json", '{"name":"dep"}');
    write("ext/node_modules/dep/index.js", "export {};");
    const extra = write("ext/node_modules/dep/extra.js", "export {};");
    const snapshot = revisionSnapshot(join(temp, "cache"), [source]);
    const copy = revisionSnapshotLocation(snapshot, source);
    // The copy has the package, but not every file of it, and not the helper.
    mkdirSync(join(copy, "node_modules", "dep"), { recursive: true });
    writeFileSync(join(copy, "package.json"), manifest({ dependencies: { dep: "1.0.0" } }));
    writeFileSync(join(copy, "node_modules", "dep", "package.json"), '{"name":"dep"}');
    writeFileSync(join(copy, "node_modules", "dep", "index.js"), "export {};");
    const entry = join(copy, "extension.ts");
    // TypeScript sources commonly import a .ts file by its .js name.
    writeFileSync(entry, 'import "./lib/helper.js";\nimport "dep/extra.js";\nexport default {};');
    let message = "";
    try {
      await bundleEntry(entry, copy, join(temp, "out"), snapshot);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain(helper);
    expect(message).toContain(extra);
    expect(message).not.toContain(snapshot.root);
  });
});

test("a folder whose name starts with two dots is part of the extension", async () => {
  await withFolder((root, write) => {
    write("package.json", manifest({ dependencies: sdk }));
    expect(classify(root, join(root, "..generated", "index.ts"))).toMatchObject({ declaredIn: "dependencies" });
  });
});

test("shared sources outside the extension folder look for packages from their own folder", async () => {
  await withFolder((temp, write) => {
    write("ext/package.json", manifest({ dependencies: { zod: "1.0.0" } }));
    write("ext/node_modules/zod/package.json", '{"name":"zod"}');
    const shared = join(temp, "shared", "util.ts");
    expect(classify(join(temp, "ext"), shared, "zod")).toEqual({ kind: "not-installed", name: "zod", outside: true });
  });
});

test("a file Bun finds but cannot bundle is not reported as missing", async () => {
  await withFolder((root, write) => {
    write("package.json", manifest());
    write("x.ts", "export const x = 1;");
    expect(classify(root, join(root, "extension.ts"), "./x.ts?raw")).toBeUndefined();
    expect(classify(root, join(root, "extension.ts"), "./x.ts")).toBeUndefined();
  });
});

test("a package missing from both the folder and its copy is not installed, not lost from the copy", async () => {
  await withFolder((temp, write) => {
    // Bun downloads a package it cannot find when no node_modules folder is above the importer.
    write("ext/package.json", manifest());
    const source = join(temp, "ext");
    const snapshot = revisionSnapshot(join(temp, "cache"), [source]);
    const copy = revisionSnapshotLocation(snapshot, source);
    mkdirSync(copy, { recursive: true });
    const sourceOf = (path: string) => revisionSnapshotSource(snapshot, path);
    const file = join(copy, "extension.ts");
    expect(classifyUnresolvedImport({ specifier: "left-pad", file, packageRoot: copy, sourceOf })).toMatchObject({
      kind: "not-installed",
    });
  });
});

test("an inspection failure keeps the bundler's own messages", () => {
  const log = {
    get position(): never {
      throw new Error("unreadable");
    },
    toString: () => "the bundler's own message",
  } as unknown as BuildMessage;
  expect(describeBuildFailure("extension.ts", "missing-root", [log])).toContain(log.toString());
});
