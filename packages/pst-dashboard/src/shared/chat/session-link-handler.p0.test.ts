import { expect, spyOn, test } from "bun:test";
import { type ResourceRef, sessionBrowser } from "@pstdio/sdk/extensions";
import { defaultPageResourceCodec, parsePageUrl, serializeWorkbenchPageUrl } from "pst-api-contracts";
import { getDashboardQueryClient } from "@/lib/query-client";
import { registerSessionProvider } from "@/modules/sessions/session-provider.fixture";
import { createWorkspacesModule } from "@/modules/workspaces/module";
import { selectDashboardProject } from "@/shared/app/project-context";
import { openDashboardResource } from "@/shared/workbench/resource-openers";
import { buildDashboardWorkspaceOptionsFromRows } from "@/shared/workspaces/workspace-options";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { createWorkbench } from "@/workbench/public/index";
import { registerWorkspaceProviderViews, workspacePages } from "@/workspaces-provider.test-support";
import { createSessionLinkHandler } from "./session-link-handler";

const openingResponse = async (request: Request) => {
  const { resources } = (await request.json()) as { resources: ResourceRef[] };
  return Response.json(
    resources.map((resource) => ({ resource, target: { kind: "page", page: workspacePages.files, resource } })),
  );
};

const projectId = "chat-link-project";

const workspace = (id: string) =>
  buildDashboardWorkspaceOptionsFromRows(
    {
      workspaces: [
        {
          id,
          project_id: projectId,
          name: id,
          workspace_shorthand: id,
          root_path: `/repo/${id}`,
          execution_kind: "local",
          provider_state: "ready",
          provider_capabilities_json: { files: "write" },
        },
      ],
    },
    projectId,
  )[0];

const projectWorkbench = () => {
  const workbench = createWorkbench();
  registerWorkspaceProviderViews(workbench);
  workbench.registerModule(createWorkspacesModule());
  selectDashboardProject(workbench, { id: projectId, name: "Chat links" });
  workbench.pageLocations.setProject(projectId);
  return workbench;
};

test("Prompt Studio links preview the configured resource without a workspace and stay in the conversation project", async () => {
  const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl?: string } };
  const previous = runtime.__PSTDIO_CONFIG__;
  const requested: ResourceRef[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { resources } = (await request.json()) as { resources: ResourceRef[] };
      requested.push(...resources);
      return Response.json(
        resources.map((resource) => ({
          resource: { ...resource, label: "Linked workspace" },
          target: { kind: "page", page: workspacePages.overview, resource },
        })),
      );
    },
  });
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  const workbench = projectWorkbench();
  const errors: string[] = [];
  const handler = createSessionLinkHandler({
    workbench,
    projectId,
    origin: "http://local",
    onError: (message) => errors.push(message),
  });
  const source = "pst://extension-resource/workspace/linked?extensionId=pstdio&projectId=";
  const candidate = { source: source + projectId, origin: "markdown" as const };
  const resource = { type: "workspace", id: "linked", extensionId: "pstdio", projectId };
  try {
    workbench.pageLocations.navigate({ kind: "page", page: workspacePages.list });
    const presentation = await handler.resolveResource!(candidate);
    expect(requested).toEqual([]);
    expect(presentation).toMatchObject({ icon: "folder-git-2", href: null });
    await handler.open(candidate);
    expect(errors).toEqual([]);
    expect(workbench.layout.getActivePanel("side")?.resource).toMatchObject(resource);
    expect(requested.at(-1)).toEqual(resource);
    requested.length = 0;
    for (const uri of [
      `${candidate.source}&projectId=other`,
      "pst://extension-resource/ticket",
      "pst://extension-resource/ticket/%ZZ",
      `pst://extension-resource/extra/../workspace/linked?projectId=${projectId}`,
    ]) {
      const invalid = { ...candidate, source: uri };
      expect(await handler.resolveResource!(invalid)).toBeNull();
      await handler.open(invalid);
    }
    expect(requested).toEqual([]);
    expect(errors).toHaveLength(4);
  } finally {
    await workbench.dispose();
    runtime.__PSTDIO_CONFIG__ = previous;
    await server.stop(true);
  }
});

test("a Prompt Studio link to another project opens the resource there with Back returning to the chat", async () => {
  const runtime = globalThis as typeof globalThis & {
    __PSTDIO_CONFIG__?: { apiBaseUrl?: string };
    window?: unknown;
  };
  const previous = { config: runtime.__PSTDIO_CONFIG__, window: runtime.window };
  const otherProjectId = "planner-project";
  let gate: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  const ticketPage = { kind: "page" as const, extensionId: "pstdio.planner", id: "ticket" };
  const opened: ResourceRef[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === `/v1/projects/${otherProjectId}`) return Response.json({ id: otherProjectId, name: "Planner" });
      if (pathname === `/v1/projects/${otherProjectId}/extensions/ui`)
        return Response.json({
          pages: [{ id: "pstdio.planner:ticket", localId: "ticket", extensionId: "pstdio.planner", path: "ticket" }],
        });
      if (pathname === `/v1/projects/${otherProjectId}/resource-openings`) {
        await gate?.promise;
        const { resources } = (await request.json()) as { resources: ResourceRef[] };
        opened.push(...resources);
        return Response.json(
          resources.map((resource) =>
            resource.id === "missing"
              ? { resource }
              : { resource, target: { kind: "page", page: ticketPage, resource } },
          ),
        );
      }
      return new Response("Not found", { status: 404 });
    },
  });
  const assigned: string[] = [];
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  Reflect.set(globalThis, "window", {
    location: { origin: "http://local", assign: (href: string) => assigned.push(href) },
  });
  const workbench = projectWorkbench();
  const errors: string[] = [];
  const handler = createSessionLinkHandler({
    workbench,
    projectId,
    origin: "http://local",
    onError: (message) => errors.push(message),
  });
  const link = (id: string) => ({
    source: `pst://extension-resource/ticket/${id}?extensionId=pstdio.planner&projectId=${otherProjectId}`,
    origin: "markdown" as const,
  });
  try {
    expect(await handler.resolveResource!(link("PS-7"))).toMatchObject({ href: null });
    await handler.open(link("PS-7"));
    expect(errors).toEqual([]);
    expect(opened).toEqual([{ type: "ticket", id: "PS-7", extensionId: "pstdio.planner", projectId: otherProjectId }]);
    // A full navigation keeps the chat project as the previous history entry.
    expect(assigned).toHaveLength(1);
    const url = new URL(assigned[0]!, "http://local");
    expect(url.pathname).toBe(`/projects/${otherProjectId}/extensions/pstdio.planner/ticket`);
    expect(url.searchParams.get("resource")).toContain("/ticket/PS-7");
    expect(url.searchParams.get("resource")).toContain(`projectId=${otherProjectId}`);

    await handler.open(link("missing"));
    expect(assigned).toHaveLength(1);
    expect(errors).toEqual([expect.stringContaining("opener is unavailable")]);

    // A newer navigation in the chat project wins over a pending cross-project lookup.
    gate = Promise.withResolvers<void>();
    const pending = handler.open(link("PS-9"));
    await Bun.sleep(20);
    workbench.pageLocations.navigate({ kind: "page", page: workspacePages.list });
    gate.resolve();
    await pending;
    expect(assigned).toHaveLength(1);
  } finally {
    await workbench.dispose();
    runtime.__PSTDIO_CONFIG__ = previous.config;
    Reflect.set(globalThis, "window", previous.window);
    await server.stop(true);
  }
});

test("absolute chat file links outside a local workspace reveal the file on this device", async () => {
  const workbench = projectWorkbench();
  const revealed: string[] = [];
  const errors: string[] = [];
  const options = {
    workbench,
    projectId,
    workspace: workspace("workspace-a"),
    origin: "http://local",
    revealInFileManager: async (path: string) => {
      revealed.push(path);
    },
    onError: (message: string) => errors.push(message),
  };
  const handler = createSessionLinkHandler(options);
  try {
    const candidate = { source: "file:///repo/workspace-a-sibling/Local%20report.md#L12", origin: "markdown" as const };
    expect(await handler.resolveResource!(candidate)).toEqual({ href: null });
    expect(await handler.resolveResource!({ ...candidate, origin: "inline-code" })).toBeNull();
    expect(revealed).toEqual([]);
    await handler.open(candidate);
    expect({ revealed, errors }).toEqual({ revealed: ["/repo/workspace-a-sibling/Local report.md"], errors: [] });

    for (const workspacePath of ["C:\\repo\\workspace-a", "\\\\server\\share\\workspace-a"]) {
      const windows = createSessionLinkHandler({ ...options, workspace: { ...options.workspace, workspacePath } });
      await windows.open({ source: "D:\\Reports\\Local report.md:12:3", origin: "markdown" });
    }
    expect(revealed.slice(1)).toEqual(["D:/Reports/Local report.md", "D:/Reports/Local report.md"]);
    expect(errors).toEqual([]);
  } finally {
    await workbench.dispose();
  }
});

test("chat links to outside paths keep their error without access to the local file manager", async () => {
  const workbench = projectWorkbench();
  const revealed: string[] = [];
  const errors: string[] = [];
  const local = workspace("workspace-a");
  const options = { workbench, projectId, origin: "http://local", onError: (message: string) => errors.push(message) };
  const candidate = { source: "/repo/other/report.md", origin: "markdown" as const };
  try {
    await createSessionLinkHandler({ ...options, workspace: local }).open(candidate);
    await createSessionLinkHandler({
      ...options,
      workspace: { ...local, device: { ownerId: "owner", id: "another-device", name: "Another device" } },
      revealInFileManager: async (path) => {
        revealed.push(path);
      },
    }).open(candidate);
    expect(revealed).toEqual([]);
    expect(errors).toEqual([
      "/repo/other/report.md: This path is outside the session workspace.",
      "/repo/other/report.md: This path is outside the session workspace.",
    ]);
  } finally {
    await workbench.dispose();
  }
});

test("a pending chat file opening yields to a newer resource opening", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl?: string } };
  const previous = runtime.__PSTDIO_CONFIG__;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { resources } = (await request.json()) as { resources: ResourceRef[] };
      if (resources[0]?.id === "workspace-a") {
        entered.resolve();
        await release.promise;
      }
      return Response.json(
        resources.map((resource) => ({ resource, target: { kind: "page", page: workspacePages.files, resource } })),
      );
    },
  });
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  const workbench = projectWorkbench();
  const errors: string[] = [];
  const handler = createSessionLinkHandler({
    workbench,
    projectId,
    workspace: workspace("workspace-a"),
    origin: "http://local",
    onError: (message) => errors.push(message),
  });
  const first = handler.open({ source: "src/app.ts:12", origin: "markdown" });
  try {
    await entered.promise;
    await openDashboardResource(workbench as WorkbenchModuleContext, {
      type: "workspace",
      extensionId: "pstdio",
      id: "workspace-b",
    });
    release.resolve();
    await first;
    expect(workbench.pages.store.getState().location?.resource?.id).toBe("workspace-b");
    expect(errors).toEqual([]);
  } finally {
    release.resolve();
    await first;
    workbench.dispose();
    runtime.__PSTDIO_CONFIG__ = previous;
    await server.stop(true);
  }
});

test("a pending sender click cannot open a session after its source tab closes", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const workbench = projectWorkbench();
  registerSessionProvider(workbench, { projectId });
  const session = (id: string) => ({ type: "session", extensionId: "pstdio", projectId, id });
  const senderPage = { kind: "page" as const, page: sessionBrowser.pages.session, resource: session("sender") };
  expect(workbench.pageLocations.navigate({ ...senderPage, resource: session("main") }).ok).toBe(true);
  await workbench.navigation.openTarget({ ...senderPage, resource: session("receiver"), region: "side", open: "pin" });
  const source = workbench.layout.getActivePanel("side")!;
  expect(source.placementIdentity).toBeDefined();

  const server = Bun.serve({
    port: 0,
    async fetch() {
      entered.resolve();
      await release.promise;
      return Response.json([{ resource: senderPage.resource, target: senderPage }]);
    },
  });
  const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl?: string } };
  const previous = runtime.__PSTDIO_CONFIG__;
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  const errors: string[] = [];
  const handler = createSessionLinkHandler({
    workbench,
    projectId,
    origin: "http://local",
    sourceRegion: () => (workbench.layout.getActivePanel("side") ? "side" : undefined),
    sourcePlacement: source.placementIdentity,
    onError: (error) => errors.push(error),
  });
  const opening = handler.openSession!("sender");
  try {
    await entered.promise;
    await workbench.closePlacement(source.placementIdentity!);
    release.resolve();
    await opening;
    expect(workbench.layout.getActivePanel("side")).toBeUndefined();
    expect(errors).toEqual([]);
  } finally {
    release.resolve();
    await opening;
    workbench.dispose();
    runtime.__PSTDIO_CONFIG__ = previous;
    await server.stop(true);
  }
});

for (const kind of ["panel", "compound"] as const) {
  test(`session file links open a configured ${kind} destination`, async () => {
    const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl?: string } };
    const previous = runtime.__PSTDIO_CONFIG__;
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        const { resources } = (await request.json()) as { resources: ResourceRef[] };
        return Response.json(
          resources.map((resource) => {
            const panel = {
              kind: "panel",
              panel: { kind: "page-slot", page: workspacePages.workspace, id: "files" },
            };
            return { resource, target: kind === "panel" ? panel : { kind: "compound", targets: [panel] } };
          }),
        );
      },
    });
    runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
    const workbench = projectWorkbench();
    const workspaceResource = { type: "workspace", id: "workspace-a" };
    workbench.pageLocations.navigate({
      kind: "page",
      page: workspacePages.workspace,
      resource: workspaceResource,
    });
    const errors: string[] = [];
    const handler = createSessionLinkHandler({
      workbench,
      projectId,
      workspace: workspace("workspace-a"),
      origin: "http://local",
      onError: (message) => errors.push(message),
    });
    try {
      const candidate = { source: "src/app.ts:12", origin: "markdown" as const };
      expect(await handler.resolveResource!(candidate)).toEqual({ href: null });
      await handler.open(candidate);
      expect(errors).toEqual([]);
      expect(workbench.pages.store.getState().location).toMatchObject({
        page: workspacePages.workspace,
        resource: workspaceResource,
        tab: "files",
      });
    } finally {
      workbench.dispose();
      runtime.__PSTDIO_CONFIG__ = previous;
      await server.stop(true);
    }
  });
}

test("chat paths become resources only when the session workspace has the file", async () => {
  const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl?: string } };
  const folders: Record<string, { files: string[]; truncated?: boolean }> = {
    "": { files: ["README.md"] },
    src: { files: ["src/app.ts"] },
    large: { files: [], truncated: true },
  };
  const requests: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/resource-openings")) return openingResponse(request);
      const path = url.searchParams.get("path") ?? "";
      requests.push(`${url.pathname.split("/").pop()} ${path}`);
      if (url.pathname.endsWith("/workspaces/workspace-a/file"))
        return path === "large/big.ts"
          ? Response.json({ error: "Workspace file is too large" }, { status: 413 })
          : Response.json({ error: "Workspace file not found" }, { status: 404 });
      const folder = folders[path];
      if (!url.pathname.endsWith("/workspaces/workspace-a/files") || !folder)
        return Response.json({ error: "Workspace directory not found" }, { status: 404 });
      return Response.json({
        workspace_id: "workspace-a",
        path,
        entries: folder.files.map((file) => ({ path: file, name: file.split("/").pop(), type: "file" })),
        truncated: folder.truncated ?? false,
      });
    },
  });
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.toString() };
  try {
    const workbench = projectWorkbench();
    const handler = createSessionLinkHandler({
      workbench,
      projectId,
      workspace: workspace("workspace-a"),
      origin: "http://local",
      onError: () => {},
    });
    const resolve = (source: string, origin: "text" | "inline-code" | "markdown") =>
      handler.resolveResource!({ source, origin });

    const href = (await resolve("src/app.ts:12", "inline-code"))?.href ?? null;
    expect(href).toContain("/extensions/pstdio.workspaces/files");
    expect(await resolve("src/app.ts:12", "inline-code")).toEqual({ href });
    expect(await resolve("README.md", "text")).toMatchObject({ href: expect.any(String) });
    expect(await resolve("large/big.ts", "text")).toMatchObject({ href: expect.any(String) });
    for (const source of ["src/missing.ts", "large/none.ts", "github.com", "Node.js"])
      expect(await resolve(source, "text")).toBeNull();
    expect(await resolve("origin/main", "inline-code")).toBeNull();

    requests.length = 0;
    expect(await resolve("src/missing.ts", "markdown")).toMatchObject({ href: expect.any(String) });
    expect(requests).toEqual([]);

    const unsynced = createSessionLinkHandler({ workbench, projectId, origin: "http://local", onError: () => {} });
    expect(await unsynced.resolveResource!({ source: "README.md", origin: "text" })).toBeNull();
  } finally {
    getDashboardQueryClient().clear();
    server.stop(true);
    delete runtime.__PSTDIO_CONFIG__;
  }
});

test("chat paths use the session workspace while another workspace is selected", async () => {
  const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl?: string } };
  const server = Bun.serve({ port: 0, fetch: openingResponse });
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  try {
    const workbench = projectWorkbench();
    workbench.pageLocations.navigate({
      kind: "page",
      page: workspacePages.workspace,
      resource: { type: "workspace", id: "workspace-b" },
    });
    const errors: string[] = [];
    const handler = createSessionLinkHandler({
      workbench,
      projectId,
      workspace: workspace("workspace-a"),
      origin: "http://local",
      onError: (message) => errors.push(message),
    });
    const candidate = { source: "src/app.ts:12", origin: "markdown" as const };
    const href = (await handler.resolveResource!(candidate))!.href!;
    expect(parsePageUrl({ url: href, projectId, pages: workbench.pages.listPages() })?.resource).toMatchObject({
      id: "workspace-a",
      metadata: { workspaceFilePath: "src/app.ts" },
    });
    await handler.open(candidate);
    expect(workbench.layout.getActivePanel("side")).toMatchObject({
      resource: { id: "workspace-a", metadata: { workspaceFilePath: "src/app.ts" } },
      position: { line: 12 },
    });
    expect(workbench.pages.store.getState().location?.resource?.id).toBe("workspace-b");
    const before = workbench.pages.store.getState().location;
    await handler.open({ source: "/repo/workspace-b/src/app.ts", origin: "tool" });
    expect(workbench.pages.store.getState().location).toBe(before);
    expect(errors).toHaveLength(1);
    await handler.open({ source: `http://local/projects/${projectId}/unknown`, origin: "markdown" });
    expect(workbench.pages.store.getState().location).toBe(before);
    expect(errors).toHaveLength(2);
    expect(
      handler.resolveHref({ source: "https://external.test/projects/other/workspace", origin: "markdown" }),
    ).toBeNull();
    selectDashboardProject(workbench, { id: "different-project", name: "Other" });
    await handler.open(candidate);
    expect(workbench.pages.store.getState().location).toBe(before);
  } finally {
    await server.stop(true);
    delete runtime.__PSTDIO_CONFIG__;
  }
});

test("a chat link offers explicit Main navigation when Side rejects its preview", async () => {
  const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl?: string } };
  const previous = runtime.__PSTDIO_CONFIG__;
  const server = Bun.serve({ port: 0, fetch: openingResponse });
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  const workbench = projectWorkbench();
  const navigate = workbench.navigation.openTarget;
  const open = spyOn(workbench.navigation, "openTarget").mockImplementation(async (target, invocation) => {
    if (target.kind === "page" && target.region === "side") throw new Error("Panel cannot open: side");
    return navigate(target, invocation);
  });
  const errors: Array<{ message: string; fallback?: { label: string; open(): Promise<void> } }> = [];
  try {
    workbench.pageLocations.navigate({
      kind: "page",
      page: workspacePages.workspace,
      resource: { type: "workspace", id: "workspace-b" },
    });
    const before = workbench.pages.store.getState().location;
    const handler = createSessionLinkHandler({
      workbench,
      projectId,
      workspace: workspace("workspace-a"),
      origin: "http://local",
      onError: (message, fallback) => errors.push({ message, fallback }),
    });
    await handler.open({ source: "src/app.ts:12", origin: "markdown" });
    expect(workbench.pages.store.getState().location).toBe(before);
    expect(errors[0]?.fallback?.label).toBe("Open in Main");
    await errors[0]?.fallback?.open();
    expect(workbench.pages.getContent()?.resource).toMatchObject({
      id: "workspace-a",
      metadata: { workspaceFilePath: "src/app.ts" },
    });
    expect(errors).toHaveLength(1);
  } finally {
    open.mockRestore();
    workbench.dispose();
    runtime.__PSTDIO_CONFIG__ = previous;
    await server.stop(true);
  }
});

test("a chat link to a section of a page opens that section", async () => {
  const workbench = projectWorkbench();
  const errors: string[] = [];
  const handler = createSessionLinkHandler({
    workbench,
    projectId,
    origin: "http://local",
    onError: (message) => errors.push(message),
  });
  const href = `${serializeWorkbenchPageUrl({
    projectId,
    location: { page: workspacePages.list },
    pages: workbench.pages.listPages(),
    resources: defaultPageResourceCodec,
  })}?tab=archived`;
  const candidate = { source: href, origin: "markdown" as const };
  expect(handler.resolveHref(candidate)).toBe(href);
  await handler.open(candidate);
  expect(errors).toEqual([]);
  expect(workbench.pages.store.getState().location).toMatchObject({ page: workspacePages.list, tab: "archived" });
  await workbench.dispose();
});

test("web link icons come from the runtime once per site", async () => {
  const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl?: string } };
  const requested: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: (request) => {
      const url = new URL(request.url);
      if (url.pathname !== "/v1/link-icons") return Response.json({ error: "Not found" }, { status: 404 });
      const target = url.searchParams.get("url")!;
      requested.push(target);
      return new URL(target).hostname === "github.com"
        ? Response.json({ data_url: "data:image/svg+xml;base64,PHN2Zy8+" })
        : Response.json({ error: "No icon found." }, { status: 404 });
    },
  });
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.toString() };
  try {
    const handler = createSessionLinkHandler({
      workbench: projectWorkbench(),
      projectId,
      workspace: workspace("workspace-a"),
      origin: "http://local",
      onError: () => {},
    });

    expect(await handler.resolveIcon!("https://github.com/pufflyai/prompt-studio")).toBe(
      "data:image/svg+xml;base64,PHN2Zy8+",
    );
    expect(await handler.resolveIcon!("https://github.com/pufflyai")).toBe("data:image/svg+xml;base64,PHN2Zy8+");
    expect(await handler.resolveIcon!("https://no-icon.example.com/page")).toBeNull();
    expect(await handler.resolveIcon!("https://no-icon.example.com/other")).toBeNull();
    expect(requested).toEqual(["https://github.com/pufflyai/prompt-studio", "https://no-icon.example.com/page"]);
  } finally {
    getDashboardQueryClient().clear();
    server.stop(true);
    delete runtime.__PSTDIO_CONFIG__;
  }
});
