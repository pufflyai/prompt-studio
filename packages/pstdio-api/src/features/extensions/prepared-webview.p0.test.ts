import { afterEach, expect, spyOn, test } from "bun:test";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { stopExtensionPreparation } from "pstdio-extensions";
import { createPreparationClient } from "pstdio-extensions/preparation-client";
import { maintainPreparedCache, preparedCacheRoot } from "pstdio-extensions/prepared-cache";
import { acquireFileMutationLock } from "pstdio-paths";
import { expectRejection } from "../../test-utils/expect-rejection";

const roots: string[] = [];
const clients: ReturnType<typeof createPreparationClient>[] = [];
const previousHome = process.env.PSTDIO_HOME;
afterEach(async () => {
  for (const client of clients.splice(0)) await client.stop();
  await stopExtensionPreparation();
  if (previousHome === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = previousHome;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("batched prepared views expose their entry stylesheet to native webview metadata", async () => {
  const root = mkdtempSync(join(tmpdir(), "webview-batch-styles-"));
  roots.push(root);
  process.env.PSTDIO_HOME = join(root, "home");
  const packagePath = join(root, "source");
  mkdirSync(packagePath);
  writeFileSync(join(packagePath, "package.json"), JSON.stringify({ name: "styled-view" }));
  const inputs = ["first", "second"].map((name) => {
    const entryPath = join(packagePath, `${name}.ts`);
    writeFileSync(entryPath, `import "./${name}.css"; export default true;`);
    writeFileSync(
      join(packagePath, `${name}.css`),
      `@font-face { font-family: "${name}-icons"; src: url("./icons.woff2"); } .${name} { color: red; }`,
    );
    return { packagePath, entryPath, packageName: "styled-view", installName: "styled-view" };
  });
  writeFileSync(join(packagePath, "icons.woff2"), "font fixture");
  const { prepareWebviewArtifacts } = await import("./prepared-webview");
  const { readWebviewEntryStyles } = await import("./extension-webview-entry-styles");
  const prepared = await prepareWebviewArtifacts(inputs, new AbortController().signal);
  for (const [index, artifact] of prepared.entries()) {
    const styles = readWebviewEntryStyles(artifact.distDir);
    expect(styles).toHaveLength(1);
    const stylesheet = Bun.file(join(artifact.distDir, styles[0]!));
    expect(await stylesheet.exists()).toBe(true);
    expect(await stylesheet.text()).toContain(`${index === 0 ? "first" : "second"}-icons`);
  }
});

test("cancelling a partially cached batch leaves unused views eligible for cleanup", async () => {
  const root = mkdtempSync(join(tmpdir(), "webview-partial-"));
  roots.push(root);
  process.env.PSTDIO_HOME = join(root, "first");
  const packagePath = join(root, "source");
  mkdirSync(packagePath);
  writeFileSync(join(packagePath, "package.json"), JSON.stringify({ name: "partial" }));
  const inputs = ["first", "second"].map((name) => {
    const entryPath = join(packagePath, `${name}.ts`);
    writeFileSync(entryPath, "export default true;");
    return { entryPath, packagePath, packageName: "partial", installName: "partial" };
  });
  const { prepareWebviewArtifacts } = await import("./prepared-webview");
  const controller = new AbortController();
  const [cached] = await prepareWebviewArtifacts(inputs, controller.signal);
  process.env.PSTDIO_HOME = join(root, "second");
  const copied = join(process.env.PSTDIO_HOME, "cache", "prepared-webviews", cached!.id);
  cpSync(cached!.root, copied, { recursive: true });
  const builder = await import("./extension-webview-builder");
  const build = spyOn(builder, "buildExtensionWebviewBatch").mockImplementation(async () => {
    controller.abort(new Error("Cancelled batch"));
    throw controller.signal.reason;
  });
  try {
    await expectRejection(prepareWebviewArtifacts(inputs, controller.signal)).toThrow("Cancelled batch");
  } finally {
    build.mockRestore();
  }
  await maintainPreparedCache(Date.now() + 7200000);
  expect(await Bun.file(join(copied, "complete.json")).exists()).toBe(false);
});

test("maintenance can reclaim incomplete artifacts after a failed build", async () => {
  const root = mkdtempSync(join(tmpdir(), "webview-failed-"));
  roots.push(root);
  process.env.PSTDIO_HOME = join(root, "home");
  const packagePath = join(root, "source");
  mkdirSync(packagePath);
  writeFileSync(join(packagePath, "package.json"), JSON.stringify({ name: "broken-view" }));
  const entryPath = join(packagePath, "main.ts");
  writeFileSync(entryPath, "export default ;");
  const { prepareWebviewArtifact, prepareWebviewArtifacts } = await import("./prepared-webview");
  const input = { packagePath, entryPath, packageName: "broken-view", installName: "broken-view" };
  const signal = new AbortController().signal;
  const release = acquireFileMutationLock(join(preparedCacheRoot(), "maintenance"));
  try {
    await expectRejection(prepareWebviewArtifacts([input], signal)).toThrow(/main.ts|Unexpected|Expected/i);
  } finally {
    release();
  }
  await expectRejection(prepareWebviewArtifact(input, signal)).toThrow();
  const directory = join(process.env.PSTDIO_HOME, "cache", "prepared-webviews");
  expect(readdirSync(directory)).toHaveLength(1);
  await maintainPreparedCache(Date.now() + 7200000);
  expect(readdirSync(directory)).toHaveLength(0);
});

for (const batch of [false, true])
  test(`${batch ? "batch" : "single"} cached views handle maintenance and cancellation while awaiting a lease`, async () => {
    const root = mkdtempSync(join(tmpdir(), "webview-lease-"));
    roots.push(root);
    process.env.PSTDIO_HOME = join(root, "home");
    const packagePath = join(root, "source");
    mkdirSync(packagePath);
    writeFileSync(join(packagePath, "package.json"), JSON.stringify({ name: "leased-view" }));
    const entryPath = join(packagePath, "main.ts");
    writeFileSync(entryPath, "export default { value: true };");
    const input = { packagePath, entryPath, packageName: "leased-view", installName: "leased-view" };
    const { prepareWebviewArtifact, prepareWebviewArtifacts } = await import("./prepared-webview");
    const controller = new AbortController();
    const prepare = async () =>
      batch
        ? (await prepareWebviewArtifacts([input], controller.signal))[0]!
        : prepareWebviewArtifact(input, controller.signal);
    const cached = await prepare();
    const contend = async (beforeRelease: () => void) => {
      const lock = join(preparedCacheRoot(), "maintenance");
      const release = acquireFileMutationLock(lock);
      const pending = prepare();
      try {
        const waiting = () => readdirSync(`${lock}.lock`).some((file) => file.endsWith(".waiting"));
        for (let attempt = 0; attempt < 2000 && !waiting(); attempt++) await Bun.sleep(1);
        expect(waiting()).toBe(true);
        beforeRelease();
        if (controller.signal.aborted) {
          await pending.catch(() => undefined);
          expect(waiting()).toBe(false);
        }
      } finally {
        release();
      }
      return pending;
    };
    const repaired = await contend(() => rmSync(join(cached.distDir, "module.js")));
    expect(await Bun.file(join(repaired.distDir, "module.js")).exists()).toBe(true);
    await expectRejection(contend(() => controller.abort(new Error("Cancelled during maintenance")))).toThrow(
      "Cancelled during maintenance",
    );
  });

for (const batch of [false, true])
  test(`${batch ? "batch" : "single"} cached frontend preparation rejects cancellation during inspection`, async () => {
    const root = mkdtempSync(join(tmpdir(), "webview-inspection-cancellation-"));
    roots.push(root);
    process.env.PSTDIO_HOME = join(root, "home");
    const packagePath = join(root, "source");
    mkdirSync(packagePath);
    writeFileSync(join(packagePath, "package.json"), JSON.stringify({ name: "cancelled-view" }));
    const entryPath = join(packagePath, "main.ts");
    writeFileSync(entryPath, "export default { value: true };");
    const input = { packagePath, entryPath, packageName: "cancelled-view", installName: "cancelled-view" };
    const client = createPreparationClient(
      () => new Worker(new URL("./prepared-webview-cancellation.fixture.ts", import.meta.url)),
    );
    clients.push(client);
    expect(await client.run("cancel-cached-frontend", { batch, input })).toBe(
      "Cancelled while inspecting cached frontend.",
    );
  });

test("queued frontend inspection and compilation share admission and never spawn after cancellation", async () => {
  const root = mkdtempSync(join(tmpdir(), "webview-queued-cancellation-"));
  roots.push(root);
  const entryPath = join(root, "main.ts");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "queued-view" }));
  writeFileSync(entryPath, "export default true;");
  let commands = 0;
  const client = createPreparationClient(() => {
    const worker = new Worker(new URL("./prepared-webview-cancellation.fixture.ts", import.meta.url));
    worker.on("message", (message) => {
      if (message.kind === "command") commands++;
    });
    return worker;
  });
  clients.push(client);
  expect(await client.run("queued", { queued: true, input: { packagePath: root, entryPath } })).toEqual([
    "Cancelled while waiting for a child slot.",
    "Build aborted.",
  ]);
  expect(commands).toBe(0);
});

test("batch frontend preparation retains the actionable missing-dependency diagnostic", async () => {
  const root = mkdtempSync(join(tmpdir(), "webview-batch-missing-dependency-"));
  roots.push(root);
  process.env.PSTDIO_HOME = join(root, "home");
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "missing-view", dependencies: { "missing-view-dependency": "1.0.0" } }),
  );
  const entryPath = join(root, "main.ts");
  writeFileSync(entryPath, 'import "missing-view-dependency"; export default true;');
  const { prepareWebviewArtifacts } = await import("./prepared-webview");
  await expectRejection(
    prepareWebviewArtifacts(
      [{ packagePath: root, entryPath, packageName: "missing-view", installName: "missing-view" }],
      new AbortController().signal,
    ),
  ).toThrow(`Missing extension webview dependencies: missing-view-dependency. Run \`bun install\` in ${root}.`);
});

test("prepared webviews serve their own styles and share content-addressed fonts", async () => {
  const root = mkdtempSync(join(tmpdir(), "webview-prepared-styles-"));
  roots.push(root);
  process.env.PSTDIO_HOME = join(root, "home");
  const packageName = "prepared-styles";
  const packagePath = join(root, "source");
  mkdirSync(packagePath);
  writeFileSync(join(packagePath, "package.json"), JSON.stringify({ name: packageName }));
  const font = Buffer.from("wOF2 example test font bytes");
  writeFileSync(join(packagePath, "original.woff2"), font);
  writeFileSync(join(packagePath, "copy.woff2"), font);
  writeFileSync(
    join(packagePath, "shared.css"),
    '@font-face{font-family:Shared;src:url("./original.woff2")} .shared{font-family:Shared}',
  );
  writeFileSync(join(packagePath, "shared.ts"), 'import "./shared.css"; export const value = Math.random();');
  writeFileSync(
    join(packagePath, "extra.css"),
    '@font-face{font-family:Extra;src:url("./copy.woff2")} .extra{color:red}',
  );
  const entries = [
    'import { value } from "./shared"; export default () => value;',
    'import { value } from "./shared"; export default () => value + 1;',
    'import "./extra.css"; export default true;',
    "export default false;",
  ].map((source, index) => {
    const entryPath = join(packagePath, `view-${index}.ts`);
    writeFileSync(entryPath, source);
    return { packagePath, entryPath, packageName, installName: packageName };
  });
  const { prepareWebviewArtifact, prepareWebviewArtifacts } = await import("./prepared-webview");
  const { readWebviewEntryStyles } = await import("./extension-webview-entry-styles");
  const signal = new AbortController().signal;
  const [first, second, extra, unstyled] = await prepareWebviewArtifacts(entries, signal);
  const single = await prepareWebviewArtifact(entries[0]!, signal);

  const readStyle = (distDir: string, selector: string) => {
    const styles = readWebviewEntryStyles(distDir);
    expect(styles).toHaveLength(1);
    const css = readFileSync(join(distDir, styles[0]!), "utf8");
    expect(css).toContain(selector);
    expect(css).not.toContain("data:font/");
    const asset = css.match(/url\(["']?([^"')]+)["']?\)/)?.[1];
    expect(asset).toMatch(/\.woff2$/);
    expect(readFileSync(join(distDir, asset!))).toEqual(font);
    return asset;
  };
  const fontAsset = readStyle(first!.distDir, ".shared");
  expect(readStyle(second!.distDir, ".shared")).toBe(fontAsset);
  expect(readStyle(extra!.distDir, ".extra")).toBe(fontAsset);
  expect(readWebviewEntryStyles(unstyled!.distDir)).toEqual([]);
  if (!single.success) throw new Error("Single webview preparation failed");
  expect(readStyle(single.distDir, ".shared")).toBe(fontAsset);
});

test("batch frontend preparation uses selected repository dependencies and refreshes after their bytes change", async () => {
  const root = mkdtempSync(join(tmpdir(), "webview-repository-dependencies-"));
  roots.push(root);
  const previousCwd = process.cwd();
  process.env.PSTDIO_HOME = join(root, "home");
  const packagePath = join(root, "installed");
  const fallback = join(root, "extensions", "repository-view");
  const dependency = join(fallback, "node_modules", "repository-view-dependency");
  mkdirSync(packagePath);
  mkdirSync(dependency, { recursive: true });
  const manifest = { name: "repository-view", dependencies: { "repository-view-dependency": "1.0.0" } };
  for (const path of [packagePath, fallback]) writeFileSync(join(path, "package.json"), JSON.stringify(manifest));
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({ name: "repository-view-dependency", main: "index.js" }),
  );
  writeFileSync(join(dependency, "index.js"), 'export const value = "first fallback bytes";');
  const entryPath = join(packagePath, "main.ts");
  writeFileSync(entryPath, 'import {value} from "repository-view-dependency"; export default value;');
  const input = { packagePath, entryPath, packageName: manifest.name, installName: manifest.name };
  try {
    process.chdir(root);
    const { prepareWebviewArtifact, prepareWebviewArtifacts } = await import("./prepared-webview");
    const signal = new AbortController().signal;
    const single = await prepareWebviewArtifact(input, signal);
    expect(await Bun.file(join(single.distDir, "module.js")).text()).toContain("first fallback bytes");
    process.env.PSTDIO_HOME = join(root, "batch-home");
    const [first] = await prepareWebviewArtifacts([input], signal);
    expect(await Bun.file(join(first!.distDir, "module.js")).text()).toContain("first fallback bytes");
    expect((await prepareWebviewArtifacts([input], signal))[0]!.id).toBe(first!.id);
    writeFileSync(join(dependency, "index.js"), 'export const value = "second fallback bytes";');
    const [second] = await prepareWebviewArtifacts([input], signal);
    expect(second!.id).not.toBe(first!.id);
    expect(await Bun.file(join(second!.distDir, "module.js")).text()).toContain("second fallback bytes");
    const refreshedSingle = await prepareWebviewArtifact(input, signal);
    expect(refreshedSingle.id).not.toBe(single.id);
    expect(await Bun.file(join(refreshedSingle.distDir, "module.js")).text()).toContain("second fallback bytes");
  } finally {
    process.chdir(previousCwd);
  }
});

test("cached batches follow browser replacements for imported view entries", async () => {
  const root = mkdtempSync(join(tmpdir(), "webview-browser-entry-"));
  roots.push(root);
  process.env.PSTDIO_HOME = join(root, "home");
  const source = join(root, "source");
  mkdirSync(source);
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({ name: "browser-entry", browser: { "./dependency.ts": "./browser.ts" } }),
  );
  writeFileSync(join(source, "main.ts"), 'export {default} from "./dependency";');
  writeFileSync(join(source, "dependency.ts"), 'export default "DIRECT_ENTRY";');
  const browser = join(source, "browser.ts");
  writeFileSync(browser, 'export default "OLD_BROWSER";');
  const input = {
    packagePath: source,
    entryPath: join(source, "main.ts"),
    packageName: "browser-entry",
    installName: "browser-entry",
  };
  const { prepareWebviewArtifacts } = await import("./prepared-webview");
  const prepare = () => prepareWebviewArtifacts([input], new AbortController().signal);
  const [before] = await prepare();
  expect(readFileSync(join(before!.distDir, "module.js"), "utf8")).toContain("OLD_BROWSER");
  writeFileSync(browser, 'export default "NEW_BROWSER";');
  const [after] = await prepare();
  expect(readFileSync(join(after!.distDir, "module.js"), "utf8")).toContain("NEW_BROWSER");
});

test("frontend inspection leaves nondeterministic macros to the actual build", async () => {
  const root = mkdtempSync(join(tmpdir(), "webview-macro-execution-"));
  roots.push(root);
  process.env.PSTDIO_HOME = join(root, "home");
  const source = join(root, "source");
  mkdirSync(source);
  writeFileSync(join(source, "package.json"), JSON.stringify({ name: "macro-execution" }));
  const counter = join(root, "counter.txt");
  writeFileSync(counter, "0");
  writeFileSync(
    join(source, "macro.ts"),
    `import {readFileSync,writeFileSync} from "node:fs"; const path=${JSON.stringify(counter)}; writeFileSync(path,String(Number(readFileSync(path,"utf8"))+1)); export function value() { return Date.now(); }`,
  );
  const entryPath = join(source, "main.ts");
  writeFileSync(entryPath, 'import {value} from "./macro" with {type:"macro"}; export default value();');
  const { prepareWebviewArtifact } = await import("./prepared-webview");
  const artifact = await prepareWebviewArtifact(
    { packagePath: source, entryPath, packageName: "macro-execution", installName: "macro-execution" },
    new AbortController().signal,
  );
  expect(readFileSync(counter, "utf8")).toBe("1");
  expect(readFileSync(join(artifact.distDir, "module.js"), "utf8")).toContain("default");
});

for (const bindings of ["exports", "symlinks"] as const)
  test(`cached frontends follow changed ${bindings} bindings over unchanged files`, async () => {
    const root = mkdtempSync(join(tmpdir(), "webview-resolution-bindings-"));
    roots.push(root);
    process.env.PSTDIO_HOME = join(root, "home");
    const source = join(root, "source");
    const modules = join(source, "node_modules");
    mkdirSync(modules, { recursive: true });
    writeFileSync(join(source, "package.json"), JSON.stringify({ name: "resolution-bindings" }));
    let change: () => void;
    let imports: string;
    if (bindings === "exports") {
      const target = join(modules, "target");
      mkdirSync(target);
      const manifest = (swapped: boolean) =>
        JSON.stringify({
          name: "target",
          exports: {
            "./left": swapped ? "./right.js" : "./left.js",
            "./right": swapped ? "./left.js" : "./right.js",
          },
        });
      writeFileSync(join(target, "package.json"), manifest(false));
      for (const name of ["left", "right"])
        writeFileSync(join(target, `${name}.js`), `export default "${name.toUpperCase()}";`);
      change = () => writeFileSync(join(target, "package.json"), manifest(true));
      imports = 'import left from "target/left"; import right from "target/right";';
    } else {
      const targets = ["left", "right"].map((name) => {
        const path = join(root, name);
        mkdirSync(path);
        writeFileSync(join(path, "package.json"), JSON.stringify({ name }));
        writeFileSync(join(path, "index.js"), `export default "${name.toUpperCase()}";`);
        return path;
      });
      const bind = (swapped: boolean) =>
        ["left", "right"].forEach((name, i) => {
          symlinkSync(targets[swapped ? 1 - i : i]!, join(modules, name), "junction");
        });
      bind(false);
      change = () => {
        for (const name of ["left", "right"]) unlinkSync(join(modules, name));
        bind(true);
      };
      imports = 'import left from "left"; import right from "right";';
    }
    const entryPath = join(source, "main.ts");
    writeFileSync(entryPath, `${imports} export default [left, right];`);
    const { prepareWebviewArtifact } = await import("./prepared-webview");
    const read = async () => {
      const artifact = await prepareWebviewArtifact(
        { packagePath: source, entryPath, packageName: "resolution-bindings", installName: "resolution-bindings" },
        new AbortController().signal,
      );
      return (await import(pathToFileURL(join(artifact.distDir, "module.js")).href)).default;
    };
    expect(await read()).toEqual(["LEFT", "RIGHT"]);
    change();
    expect(await read()).toEqual(["RIGHT", "LEFT"]);
  });
