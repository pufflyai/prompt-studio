import { expect, test } from "bun:test";
import type { MarketplaceExtension, ProjectExtensionInstance } from "@pstdio/sdk/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { inspectSource } from "@/shared/extensions/direct-install";
import { getProjectExtensionQueries } from "@/shared/extensions/project-extension-queries";
import { getExtensionActions } from "./extension-actions";
import { useExtensionPanelActions } from "./use-extension-panel-actions";

const installed = (name: string): ProjectExtensionInstance => ({
  id: `${name}-instance`,
  projectId: "project",
  extensionId: `example.${name}`,
  installedExtensionId: `${name}-source`,
  installName: name,
  name,
  displayName: name,
  sourcePath: `/extensions/${name}`,
  scope: "global",
  status: "loaded",
  enabled: true,
  config: {},
  canUpgrade: true,
  updateAvailable: false,
});

test("retry uploads the corrected extension folder after validation fails", async () => {
  const projectId = "folder-retry";
  const previews: unknown[] = [];
  const uploads: Array<Record<string, string>> = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      if (request.url.endsWith("/install-target")) {
        const body = await request.json();
        previews.push(body);
        return Response.json({ ...body, host: "Mac", project: "Project" });
      }
      if (request.method !== "POST" || new URL(request.url).pathname !== `/v1/projects/${projectId}/extensions/install`)
        return Response.json({ error: "Unexpected request" }, { status: 404 });
      const form = await request.formData();
      expect(form.get("expectedId")).toBe("example.folder");
      expect(form.get("expectedScope")).toBe("repo");
      const files = form.getAll("files") as File[];
      const contents = Object.fromEntries(await Promise.all(files.map(async (file) => [file.name, await file.text()])));
      uploads.push(contents);
      if (!contents["view.ts"])
        return Response.json({ error: "Webview source is missing", code: "extension_invalid" }, { status: 422 });
      return Response.json({ extension: { ...installed("folder"), projectId } }, { status: 201 });
    },
  });
  const globals = globalThis as unknown as { __PSTDIO_CONFIG__?: { apiBaseUrl: string } };
  const previous = globals.__PSTDIO_CONFIG__;
  globals.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  const client = new QueryClient();
  const manifest = { publisher: "example", name: "folder", version: "1.0.0", pstdio: { scope: "repo" } };
  const initialManifest = new File([JSON.stringify(manifest)], "package.json");
  let files = [initialManifest];
  let scans = 0;
  const directory = {
    name: "folder",
    createReader() {
      scans++;
      let entries = files.map((file) => ({
        name: file.name,
        isFile: true,
        file: (read: (value: File) => void) => read(file),
      }));
      return {
        readEntries(read: (batch: typeof entries) => void) {
          const batch = entries;
          entries = [];
          read(batch);
        },
      };
    },
  } as unknown as FileSystemDirectoryEntry;
  let controls!: ReturnType<typeof useExtensionPanelActions>;
  const Probe = () => {
    controls = useExtensionPanelActions(projectId);
    return null;
  };
  try {
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
    const owner = getExtensionActions(getProjectExtensionQueries(projectId).extensions);
    const inspect = () => inspectSource(projectId, { kind: "drop", directory }, new AbortController().signal);
    const review = await inspect();
    expect(previews).toEqual([{ id: "example.folder", scope: "repo", installName: "folder" }]);
    expect(uploads).toHaveLength(0);
    await expect(controls.handleDirectInstall(review)).rejects.toThrow("Webview source is missing");
    expect(uploads).toEqual([{ "package.json": JSON.stringify(manifest) }]);
    expect(scans).toBe(1);
    const updatedManifest = JSON.stringify({ ...manifest, version: "2.0.0" });
    files = [new File([updatedManifest], "package.json"), new File(["export {};"], "view.ts")];
    const repaired = await inspect();
    expect(repaired.target.version).toBe("2.0.0");
    await controls.handleDirectInstall(repaired);
    expect(uploads.slice(1)).toEqual([{ "package.json": updatedManifest, "view.ts": "export {};" }]);
    expect(owner.getSnapshot().actions.$direct).toBeUndefined();
    expect(scans).toBe(2);
  } finally {
    globals.__PSTDIO_CONFIG__ = previous;
    client.clear();
    await server.stop(true);
  }
});

test("installs hand off to the exact instance and same-name upgrades respect host capacity", async () => {
  const targets = [installed("one"), { ...installed("two"), installName: "one" }, installed("three")];
  const gates = targets.map(() => Promise.withResolvers<void>());
  const started: string[] = [];
  const requests: unknown[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      const path = new URL(request.url).pathname;
      if (path.endsWith("/upgrade")) {
        const index = targets.findIndex((entry) => path.includes(entry.id));
        started.push(targets[index]!.installName);
        await gates[index]!.promise;
        return Response.json({ changed: true, extension: { ...targets[index]!, canUpgrade: false } });
      }
      if (request.method === "POST" && path === "/v1/projects/project/extensions/install") {
        requests.push(await request.json());
        return Response.json({ extension: targets[0] });
      }
      if (request.method === "PATCH" && path === "/v1/projects/project/extensions/one-instance")
        return Response.json(targets[0]);
      return Response.json({ error: `Unexpected request: ${request.method} ${path}` }, { status: 404 });
    },
  });
  const globals = globalThis as unknown as { __PSTDIO_CONFIG__?: { apiBaseUrl: string } };
  const previous = globals.__PSTDIO_CONFIG__;
  globals.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  const client = new QueryClient();
  client.setQueryData(["project-extensions", "project"], { extensions: [], marketplace: [] });
  let controls!: ReturnType<typeof useExtensionPanelActions>;
  const Probe = () => {
    controls = useExtensionPanelActions("project", 2);
    return null;
  };
  const owner = getExtensionActions(getProjectExtensionQueries("project").extensions);
  const until = async (ready: () => boolean) => {
    while (!ready()) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  try {
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
    const available: MarketplaceExtension<true> = {
      installName: "one",
      extensionId: "example.one",
      displayName: "one",
      description: "",
      installed: false,
      origin: { kind: "git", url: "https://example.com/tools", ref: "main", path: "one" },
    };
    await controls.handleInstall(available);
    expect(requests[0]).toEqual({ source: { kind: "catalog", name: "example.one" }, expectedId: "example.one" });
    expect(owner.getSnapshot().installedIds["marketplace:one"]).toBe(targets[0]!.id);
    expect(owner.getSnapshot().actions).toEqual({});
    const toggle = controls.handleToggle(targets[0]!, false);
    expect(owner.getSnapshot().actions[targets[0]!.id]).toMatchObject({ operation: "toggle", status: "running" });
    expect(await controls.handleUpgrade(targets[0]!)).toBe(false);
    await toggle;
    expect(owner.getSnapshot().actions).toEqual({});

    await owner.run(targets[0]!.id, { running: "Updating", failed: "Update failed" }, async () => {
      throw new Error("Earlier attempt");
    });
    await controls.handleDirectInstall({
      source: { kind: "host-folder", path: "/one", link: true },
      target: {
        id: "example.one",
        installName: "one",
        scope: "user",
        host: "Mac",
        project: "Project",
        expectedSource: "d".repeat(64),
      },
    });
    expect(requests[1]).toMatchObject({
      expectedSource: "d".repeat(64),
      source: { kind: "host-folder", path: "/one", link: true },
    });
    expect(owner.getSnapshot().actions).toEqual({});
    expect(owner.getSnapshot().installedIds).toEqual({ "marketplace:one": targets[0]!.id });

    const batch = controls.handleUpgradeAll(targets);
    await until(() => started.length === 2);
    expect(owner.getSnapshot().batch?.ids).toEqual(targets.map(({ id }) => id));
    expect(Object.values(owner.getSnapshot().actions).filter((entry) => entry.status === "running")).toHaveLength(2);
    expect(owner.getSnapshot().actions[targets[2]!.id]?.status).toBe("queued");
    expect(await controls.handleUpgrade(targets[0]!)).toBe(false);
    expect(await controls.handleUpgrade(targets[2]!)).toBe(false);
    expect(started).toHaveLength(2);
    gates[0]!.resolve();
    await until(() => started.length === 3);
    expect(owner.getSnapshot().actions[targets[0]!.id]).toBeUndefined();
    expect(owner.getSnapshot().batch?.completed).toBe(1);
    gates[1]!.resolve();
    gates[2]!.resolve();
    await batch;
    expect(owner.getSnapshot().batch).toBeUndefined();
    expect(owner.getSnapshot().actions).toEqual({});
    // A batch excludes an already active individual operation on the same instance.
    const individual = controls.handleUpgrade(targets[0]!);
    const overlapping = controls.handleUpgradeAll(targets);
    expect(owner.getSnapshot().batch?.ids).toEqual(targets.slice(1).map(({ id }) => id));
    await Promise.all([individual, overlapping]);
    expect(owner.getSnapshot().batch).toBeUndefined();
  } finally {
    for (const gate of gates) gate.resolve();
    globals.__PSTDIO_CONFIG__ = previous;
    client.clear();
    await server.stop(true);
  }
});
