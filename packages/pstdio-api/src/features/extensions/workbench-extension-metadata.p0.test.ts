import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ContributionKind,
  ExtensionDefinition,
  WebviewCapabilityDeclaration,
} from "pstdio-api-contracts/extension-kernel";
import { type LoadedExtensionSource, normalizeExtensionSources } from "pstdio-extensions";
import { readPublishedWebviewRevision, recordPublishedWebviewRevision } from "pstdio-extensions/prepared-cache";
import { createExtensionWebviewAccess } from "./extension-webview-access";
import { prepareWebviewBuildCache } from "./extension-webview-build-cache";
import {
  type BuildWorkbenchExtensionMetadataInput,
  buildWorkbenchExtensionMetadata as buildMetadata,
} from "./workbench-extension-metadata";

const webviewUrlIssuer = createExtensionWebviewAccess({ signingKey: Buffer.from("test-webview-signing-key") });

const buildWorkbenchExtensionMetadata = (input: Omit<BuildWorkbenchExtensionMetadataInput, "webviewUrlIssuer">) =>
  buildMetadata({ ...input, webviewUrlIssuer });

const defineContribution = <const Kind extends ContributionKind, Definition extends { id: string }>(
  kind: Kind,
  definition: Definition,
) => ({ ...definition, ref: { kind, id: definition.id } });

const defineCommand = <Definition extends { id: string }>(definition: Definition) =>
  defineContribution("command", definition);
const defineKeybinding = <Definition extends { id: string }>(definition: Definition) =>
  defineContribution("keybinding", definition);
const defineMode = <const Definition extends { id: string }>(definition: Definition) =>
  defineContribution("mode", definition);
const definePlacement = <Definition extends { id: string }>(definition: Definition) =>
  defineContribution("placement", definition);
const defineView = <Definition extends { id: string }>(definition: Definition) =>
  defineContribution("view", definition);
const defineExtension = <const Definition extends ExtensionDefinition>(definition: Definition) => definition;
const packageAsset = (path: string, baseUrl: string) => ({ kind: "package-asset" as const, path, baseUrl });
const projectMode = { extensionId: "pstdio", kind: "mode" as const, id: "project" };

const source = (definition: LoadedExtensionSource["definition"]): LoadedExtensionSource => ({
  sourcePath: "/extension/extension.ts",
  sourceKind: "local_path" as const,
  packagePath: "/extension",
  manifest: {
    id: "pstdio.lab",
    name: "lab",
    displayName: "Lab",
    description: "Lab extension for dashboard experiments.",
    version: "1.0.0",
    publisher: "pstdio",
    main: "./extension.ts",
    enginesPstdio: "^0.1.0",
  },
  definition,
});

const webviewRuntime = (entryPath: string, capabilities?: WebviewCapabilityDeclaration[]) => {
  const view = defineView({
    id: "page",
    title: "Lab",
    body: {
      kind: "webview" as const,
      entry: packageAsset(entryPath, "file:///extension/extension.ts"),
      capabilities,
    },
  });
  return normalizeExtensionSources([
    source(
      defineExtension({
        views: [view],
        placements: [
          definePlacement({
            id: "page.project",
            mode: projectMode,
            item: { kind: "view", view: view.ref, presence: "open" },
            region: "main",
          }),
        ],
      }),
    ),
  ]);
};

describe("buildWorkbenchExtensionMetadata", () => {
  test("legacy cache preparation cannot overwrite an established publication marker", () => {
    const root = mkdtempSync(join(tmpdir(), "webview-publication-migration-"));
    const dist = join(root, "dist");
    mkdirSync(dist);
    writeFileSync(join(dist, "module.js"), "old bytes");
    writeFileSync(join(dist, "build-signature.txt"), "old-signature");
    recordPublishedWebviewRevision(dist, "new-publication");
    try {
      prepareWebviewBuildCache(dist, new Set());
      expect(readPublishedWebviewRevision(dist)).toBe("new-publication");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  test("keeps published bytes as the URL identity while a replacement is still being validated", () => {
    const root = mkdtempSync(join(tmpdir(), "webview-publication-identity-"));
    const dist = join(root, "installed-lab", "pstdio.lab.view.page", "dist");
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(dist, "module.js"), 'console.log("published A");');
    writeFileSync(join(dist, "build-signature.txt"), "prepared:artifact-a");
    const revisions = new Map([["pstdio.lab", "reported-a"]]);
    const metadata = () => {
      const view = buildWorkbenchExtensionMetadata({
        installedExtensionIdsByExtensionId: new Map([["pstdio.lab", "installed-lab"]]),
        installNamesByExtensionId: new Map(),
        assetRevisionsByExtensionId: revisions,
        runtime: webviewRuntime("./src/main.tsx"),
        webviewCacheRoot: root,
      }).views[0]!;
      if (view.body.kind !== "webview") throw new Error("Expected webview");
      return view.body.webview.moduleUrl;
    };
    try {
      const published = metadata();
      // The guarded success report precedes the final input guard and publication.
      revisions.set("pstdio.lab", "validated-b");
      expect(metadata()).toBe(published);
      prepareWebviewBuildCache(dist, new Set());
      expect(metadata()).toBe(published);
      writeFileSync(join(dist, "module.js"), 'console.log("published B");');
      writeFileSync(join(dist, "build-signature.txt"), "prepared:artifact-b");
      recordPublishedWebviewRevision(dist, "prepared:artifact-b");
      expect(metadata()).not.toBe(published);
      expect(readFileSync(join(dist, "module.js"), "utf8")).toContain("published B");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("loads the entry stylesheet once instead of also mounting deferred chunk styles", () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-webview-styles-"));
    const dist = join(root, "installed-lab", "pstdio.lab.view.page", "dist");
    mkdirSync(dist, { recursive: true });
    for (const file of ["module.css", "chunk-details.css", "chunk-editor.css"])
      writeFileSync(join(dist, file), "body {}");
    try {
      const metadata = buildWorkbenchExtensionMetadata({
        installedExtensionIdsByExtensionId: new Map([["pstdio.lab", "installed-lab"]]),
        installNamesByExtensionId: new Map([["pstdio.lab", "extension-lab"]]),
        runtime: webviewRuntime("./src/main.tsx"),
        webviewCacheRoot: root,
      });
      const body = metadata.views[0]?.body;
      if (body?.kind !== "webview") throw new Error("Expected a webview body");
      const entryStyle = webviewUrlIssuer.stylesheetUrl({
        installedExtensionId: "installed-lab",
        webviewId: "pstdio.lab.view.page",
      });
      expect(body.webview.styles).toEqual([entryStyle]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("publishes extension identity and typed mode identity", () => {
    const mode = defineMode({ id: "review", label: "Review", icon: "message-circle", regions: ["main"] });
    const metadata = buildWorkbenchExtensionMetadata({
      installNamesByExtensionId: new Map(),
      runtime: normalizeExtensionSources([source(defineExtension({ modes: [mode] }))]),
      webviewCacheRoot: "/cache",
    });

    expect(metadata.extensions[0]?.description).toBe("Lab extension for dashboard experiments.");
    expect(metadata.modes[0]).toEqual({
      id: "pstdio.lab.mode.review",
      localId: "review",
      extensionId: "pstdio.lab",
      label: "Review",
      icon: "message-circle",
      regions: ["main"],
    });
  });

  test("publishes the project extension owner with each extension", () => {
    const metadata = buildWorkbenchExtensionMetadata({
      extensionInstanceIdsByExtensionId: new Map([["pstdio.lab", "instance-1"]]),
      installedExtensionIdsByExtensionId: new Map([["pstdio.lab", "installed-1"]]),
      installNamesByExtensionId: new Map([["pstdio.lab", "extension-lab"]]),
      runtime: normalizeExtensionSources([source(defineExtension({}))]),
      webviewCacheRoot: "/cache",
    });

    expect(metadata.extensions[0]).toMatchObject({
      extensionInstanceId: "instance-1",
      installedExtensionId: "installed-1",
      installName: "extension-lab",
    });
  });

  test("adds signed bridge URLs and preserves capabilities on managed webview bodies", () => {
    const metadata = buildWorkbenchExtensionMetadata({
      assetRevisionsByExtensionId: new Map([["pstdio.lab", "build-2"]]),
      installedExtensionIdsByExtensionId: new Map([["pstdio.lab", "installed-lab"]]),
      installNamesByExtensionId: new Map([["pstdio.lab", "extension-lab"]]),
      runtime: webviewRuntime("./src/main.tsx", ["commands.execute", "preferences.set@1"]),
      webviewCacheRoot: "/cache",
    });

    const view = metadata.views[0];
    expect(view).toMatchObject({ id: "pstdio.lab.view.page", localId: "page" });
    expect(view?.body.kind).toBe("webview");
    if (view?.body.kind !== "webview") throw new Error("Expected a webview body");
    expect(view.body.webview.runtimeUrl).toBe(
      webviewUrlIssuer.runtimeUrl(
        { installedExtensionId: "installed-lab", webviewId: "pstdio.lab.view.page" },
        "build-2",
      ),
    );
    expect(view.body.webview.moduleUrl).toBe(
      webviewUrlIssuer.assetUrl(
        { installedExtensionId: "installed-lab", webviewId: "pstdio.lab.view.page" },
        "module.js",
        "build-2",
      ),
    );
    expect(view.body.webview.capabilities).toEqual(["commands.execute", "preferences.set@1"]);
  });

  test("lists webview views of an extension that is not installed without asset URLs", () => {
    const metadata = buildWorkbenchExtensionMetadata({
      installNamesByExtensionId: new Map([["pstdio.lab", "extension-lab"]]),
      runtime: webviewRuntime("./src/main.tsx"),
      webviewCacheRoot: "/cache",
    });

    expect(metadata.views[0]).toMatchObject({ id: "pstdio.lab.view.page" });
    expect(metadata.views[0]?.body).toMatchObject({ kind: "webview", webview: { runtimeUrl: "", moduleUrl: "" } });
  });

  test("keeps native callback and typed command metadata on the view body", () => {
    const restart = defineCommand({ id: "restart", title: "Restart rows", async run() {} });
    const services = defineView({
      id: "services",
      title: "Services",
      body: {
        kind: "dataTable" as const,
        columns: [] as never[],
        query: async () => ({ rows: [] }),
        selectionMode: "multiple" as const,
        selectionActions: [{ id: "restart", label: "Restart selected", command: restart.ref }],
      },
    });
    const metadata = buildWorkbenchExtensionMetadata({
      installNamesByExtensionId: new Map(),
      runtime: normalizeExtensionSources([
        source(
          defineExtension({
            commands: [restart],
            views: [services],
            keybindings: [
              defineKeybinding({
                id: "restart",
                key: "mod+shift+r",
                action: { kind: "command", target: { command: restart.ref } },
              }),
            ],
          }),
        ),
      ]),
      webviewCacheRoot: "/cache",
    });

    expect(metadata.views[0]?.body).toMatchObject({
      kind: "dataTable",
      queryHandlerId: "pstdio.lab.view.services.dataTable.query",
      selectionActions: [
        {
          id: "restart",
          label: "Restart selected",
          command: { extensionId: "pstdio.lab", kind: "command", id: "restart" },
        },
      ],
    });
    expect(metadata.keybindings?.[0]).toMatchObject({
      action: {
        kind: "command",
        target: { command: { extensionId: "pstdio.lab", kind: "command", id: "restart" } },
      },
      canonicalChord: "Mod+Shift+R",
    });
  });

  test("does not emit unsupported html webviews", () => {
    const metadata = buildWorkbenchExtensionMetadata({
      installedExtensionIdsByExtensionId: new Map([["pstdio.lab", "installed-lab"]]),
      installNamesByExtensionId: new Map([["pstdio.lab", "extension-lab"]]),
      runtime: webviewRuntime("./static.html"),
      webviewCacheRoot: "/cache",
    });

    expect(metadata.views).toEqual([]);
  });
});
