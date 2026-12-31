import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { EXTENSION_API_VERSION, supportsExtensionApiVersion } from "pst-api-contracts/extension-kernel";
import { acceptPreparedRevision, dashboardExtensionHostCapabilities, prepareExtensionRevision } from "pst-extensions";
import { packExtensionSource } from "pst-extensions/distribution";
import {
  checkExtensionSource,
  checkExtensionsRoot,
  hashExtensionSource,
  loadExtensionSource,
} from "./extension-runtime";
import { prepareRegistryPublication } from "./prepare-registry-publication";

const makeExtension = () => {
  const root = mkdtempSync(join(tmpdir(), "pstdio-extension-runtime-test-"));
  writePackage(root, "x");
  writeFileSync(join(root, "extension.ts"), "export default {};\n");
  return root;
};

const writePackage = (root: string, name: string, fields: Record<string, unknown> = {}) => {
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name,
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      ...fields,
    }),
  );
};

describe("hashExtensionSource", () => {
  test("ignores files matched by the extension gitignore", () => {
    const root = makeExtension();
    writeFileSync(join(root, ".gitignore"), "dist/\n*.log\n");
    mkdirSync(join(root, "dist"), { recursive: true });
    writeFileSync(join(root, "dist", "bundle.js"), "one");
    writeFileSync(join(root, "debug.log"), "one");

    try {
      const before = hashExtensionSource(root);
      writeFileSync(join(root, "dist", "bundle.js"), "two");
      writeFileSync(join(root, "debug.log"), "two");
      expect(hashExtensionSource(root)).toBe(before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("hashes generated files when they are not ignored", () => {
    const root = makeExtension();
    mkdirSync(join(root, "dist"), { recursive: true });
    writeFileSync(join(root, "dist", "lab-page.html"), "one");

    try {
      const before = hashExtensionSource(root);
      writeFileSync(join(root, "dist", "lab-page.html"), "two");
      expect(hashExtensionSource(root)).not.toBe(before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

test("installed checks use the prebuilt release until its source changes", async () => {
  const root = mkdtempSync(join(tmpdir(), "installed-check-"));
  const path = join(root, "example");
  const dependency = join(path, "node_modules", "build-helper");
  try {
    mkdirSync(dependency, { recursive: true });
    writePackage(path, "example", { dependencies: { "build-helper": "1.0.0" } });
    writeFileSync(
      join(dependency, "package.json"),
      JSON.stringify({ name: "build-helper", version: "1.0.0", main: "index.js" }),
    );
    writeFileSync(join(dependency, "index.js"), "export default {};");
    const entry = join(path, "extension.ts");
    writeFileSync(entry, 'export { default } from "build-helper";');
    const revision = await prepareExtensionRevision(path);
    await acceptPreparedRevision(path, { ...revision, prebuiltRelease: true });
    rmSync(join(path, "node_modules"), { recursive: true });

    const check = await checkExtensionsRoot(root);
    expect(check.errorCount).toBe(0);
    expect(check.extensions[0]?.sourcePath).toBe(entry);
    writeFileSync(entry, 'import "./missing"; export default {};');
    expect((await checkExtensionsRoot(root)).errorCount).toBeGreaterThan(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("first-party extension loading", () => {
  test("preserves icon metadata in installed snapshots", async () => {
    const root = makeExtension();
    writePackage(root, "reports", { icon: "FileChartColumn" });
    try {
      const loaded = await loadExtensionSource(root);
      expect(loaded.metadata).toMatchObject({ id: "pstdio.reports", icon: "FileChartColumn" });
      expect(loaded.manifest).toMatchObject({ id: "pstdio.reports", icon: "FileChartColumn" });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("loads compatible webviews and typed command middleware", async () => {
    const sourcePath = makeExtension();
    writeFileSync(join(sourcePath, "page.ts"), "export default {render(){}};");
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `export default {
      commands:[{id:"save",ref:{kind:"command",id:"save"},title:"Save",run:()=>({saved:true})}],
      middlewares:[{id:"validate",ref:{kind:"middleware",id:"validate"},command:{kind:"command",id:"save"},run:()=>{}}],
      views:[{id:"page",ref:{kind:"view",id:"page"},title:"Contract view",body:{kind:"webview",entry:{kind:"package-asset",path:"./page.ts",baseUrl:import.meta.url},capabilities:["commands.execute"]}}]
    };`,
    );
    try {
      const loaded = await loadExtensionSource(sourcePath);
      const result = await checkExtensionSource(sourcePath, resolve(sourcePath, ".."));
      expect(supportsExtensionApiVersion(String(loaded.manifest.enginesPstdio), EXTENSION_API_VERSION)).toBe(true);
      expect(result.check.errorCount, JSON.stringify(result.check.diagnostics)).toBe(0);
      expect(result.check.middlewares).toContainEqual(
        expect.objectContaining({ commandId: "pstdio.x.command.save", id: "pstdio.x.middleware.validate" }),
      );
      expect(result.check.views.some((view) => view.body.kind === "webview")).toBe(true);
    } finally {
      rmSync(sourcePath, { recursive: true, force: true });
    }
  });
});

describe("checkExtensionSource alpha.4", () => {
  test("includes typed keybindings and reports invalid chords", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-extension-keybinding-check-"));
    writePackage(root, "keybinding-check");
    writeFileSync(
      join(root, "extension.ts"),
      `const preview = {
        id: "preview",
        ref: { kind: "command", id: "preview" },
        title: "Preview",
        run: async () => null,
      };
      export default {
        commands: [preview],
        keybindings: [
          { id: "preview", ref: { kind: "keybinding", id: "preview" }, key: "mod+shift+p", win: "ctrl+shift+p", action: { kind: "command", target: { command: preview.ref } } },
          { id: "duplicate", ref: { kind: "keybinding", id: "duplicate" }, key: "cmd+shift+p", action: { kind: "command", target: { command: preview.ref } } },
          { id: "modifier-only", ref: { kind: "keybinding", id: "modifier-only" }, key: "ctrl", action: { kind: "command", target: { command: preview.ref } } },
        ],
      };`,
    );

    try {
      const result = await checkExtensionSource(root, resolve(root, ".."));
      expect(result.check.keybindings).toEqual([
        expect.objectContaining({
          id: "pstdio.keybinding-check.keybinding.preview",
          action: {
            kind: "command",
            target: { command: { extensionId: "pstdio.keybinding-check", kind: "command", id: "preview" } },
          },
          canonicalChord: "Mod+Shift+P",
        }),
      ]);
      expect(result.check.diagnostics).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "duplicate_keybinding_chord" }),
          expect.objectContaining({ code: "invalid_keybinding" }),
        ]),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("reports duplicate keybindings across extension folders", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-extension-duplicate-keybinding-"));
    for (const [folder, name, key] of [
      ["two", "second", "mod+shift+p"],
      ["one", "first", "cmd+shift+p"],
    ] as const) {
      const extensionRoot = join(root, folder);
      mkdirSync(extensionRoot, { recursive: true });
      writePackage(extensionRoot, name);
      writeFileSync(
        join(extensionRoot, "extension.ts"),
        `const preview = { id: "preview", ref: { kind: "command", id: "preview" }, title: "Preview", run: async () => null };
        export default {
          commands: [preview],
          keybindings: [{ id: "preview", ref: { kind: "keybinding", id: "preview" }, key: ${JSON.stringify(key)}, action: { kind: "command", target: { command: preview.ref } } }],
        };`,
      );
    }

    try {
      const check = await checkExtensionsRoot(root);
      expect(check.keybindings?.map((binding) => binding.id)).toEqual(["pstdio.first.keybinding.preview"]);
      expect(check.diagnostics).toContainEqual(expect.objectContaining({ code: "duplicate_keybinding_chord" }));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("checks native view bridge capabilities", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-extension-host-capability-"));
    writePackage(root, "host-capability-check");
    writeFileSync(
      join(root, "extension.ts"),
      `export default {
        views: [{
          id: "rows",
          ref: { kind: "view", id: "rows" },
          title: "Rows",
          body: { kind: "dataTable", columns: [], query: async () => ({ rows: [] }) },
        }],
      };`,
    );
    const hostCapabilities = {
      ...dashboardExtensionHostCapabilities,
      hostVersion: "0.25.1",
      capabilities: Object.fromEntries(
        Object.entries(dashboardExtensionHostCapabilities.capabilities).filter(
          ([name]) => name !== "view.data-table.v1",
        ),
      ),
    };

    try {
      const result = await checkExtensionSource(root, resolve(root, ".."), { hostCapabilities });
      expect(result.check.diagnostics).toContainEqual(
        expect.objectContaining({
          code: "extension_host_capability_missing",
          metadata: expect.objectContaining({
            contributionId: "pstdio.host-capability-check.view.rows",
            missingCapability: "view.data-table.v1",
          }),
        }),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("reports invalid view source and webview capabilities", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-extension-invalid-webview-"));
    writePackage(root, "invalid-webview");
    writeFileSync(
      join(root, "extension.ts"),
      `export default {
        views: [{
          id: "page",
          ref: { kind: "view", id: "page" },
          title: "Page",
          body: {
            kind: "webview",
            entry: { kind: "package-asset", path: "./page.md", baseUrl: import.meta.url },
            capabilities: ["commands.execute@2", "shell.escape"],
          },
        }],
      };`,
    );
    writeFileSync(join(root, "page.md"), "# page");

    try {
      const result = await checkExtensionSource(root, resolve(root, ".."));
      expect(result.check.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(
        expect.arrayContaining([
          "view_webview_unsupported",
          "unsupported_webview_capability_version",
          "unsupported_webview_capability",
        ]),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("preserves missing package manifest field diagnostics", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-extension-missing-fields-"));
    writeFileSync(join(root, "extension.ts"), "export default {};\n");
    writePackage(root, "missing-fields", { publisher: undefined, main: undefined, engines: {} });

    try {
      const result = await checkExtensionSource(root, resolve(root, ".."));
      expect(result.loaded).toBeNull();
      expect(result.check.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
        "extension_manifest_missing_field",
        "extension_manifest_missing_field",
        "extension_manifest_missing_field",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

test("installed checks resolve companion lanes and reject unavailable or ambiguous targets", async () => {
  const root = mkdtempSync(join(tmpdir(), "board-lane-check-"));
  const add = (name: string, definition: string) => {
    const folder = join(root, name);
    mkdirSync(folder);
    writePackage(folder, name);
    writeFileSync(join(folder, "extension.ts"), `export default ${definition}`);
  };
  const companion = `{
   commands:[{id:"lookup", title:"Lookup", ref:{kind:"command",id:"lookup"}, readOnly:true, run:async()=>({rows:[],nextCursor:null})}],
   boardLanes:[{target:{extensionId:"pstdio.board",kind:"view",id:"tickets"},query:{kind:"command",id:"lookup"}}]
 }`;
  try {
    add("tracks", companion);
    expect((await checkExtensionsRoot(root)).diagnostics.some((d) => d.code === "invalid_board_lane")).toBe(true);
    add(
      "board",
      `{ views:[{id:"tickets",ref:{kind:"view",id:"tickets"}, title:"Tickets",body:{kind:"kanban",query:async()=>({rows:[]})}}] }`,
    );
    const installed = await checkExtensionsRoot(root);
    expect(installed.boardLanes?.map((l) => l.viewId)).toEqual(["pstdio.board.view.tickets"]);
    add("epics", companion);
    const conflict = await checkExtensionsRoot(root);
    expect(conflict.boardLanes ?? []).toHaveLength(0);
    expect(conflict.diagnostics.filter((d) => d.code === "invalid_board_lane" && d.severity === "error")).toHaveLength(
      2,
    );
    const archive = join(root, "tracks.tgz");
    await Bun.write(archive, (await packExtensionSource(join(root, "tracks"))).bytes);
    await prepareRegistryPublication(archive, root, { runtime: false, preview: true });
    expect(await Bun.file(join(root, "preview.json")).exists()).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("installed versions of one extension can provide the same theme", async () => {
  const root = mkdtempSync(join(tmpdir(), "installed-themes-"));
  try {
    for (const version of ["1.0.0", "2.0.0"]) {
      const path = join(root, version);
      mkdirSync(path);
      writePackage(path, "example", { version });
      writeFileSync(
        join(path, "theme.json"),
        JSON.stringify({ type: "dark", colors: { "editor.background": "#111111" } }),
      );
      writeFileSync(
        join(path, "extension.ts"),
        `export default {
        themes: [{ id: "night", ref: { kind: "theme", id: "night" }, title: "Night",
          format: "vscode-color-theme", mode: "dark",
          source: { kind: "package-asset", path: "./theme.json", baseUrl: import.meta.url } }]
      };`,
      );
    }
    const check = await checkExtensionsRoot(root);
    expect(check.extensions).toHaveLength(2);
    expect(check.themes).toHaveLength(1);
    expect(check.errorCount).toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
