import { afterEach, expect, test } from "bun:test";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { createWorkbench, submittedLabel } from "@/workbench/public/index";
import { createProjectsModule } from "../module";
import { getProjectCreation, projectCreationPresentation } from "./project-creation";

const originalConfig = Object.getOwnPropertyDescriptor(globalThis, "__PSTDIO_CONFIG__");
const servers: ReturnType<typeof Bun.serve>[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
  if (originalConfig) Object.defineProperty(globalThis, "__PSTDIO_CONFIG__", originalConfig);
  else Reflect.deleteProperty(globalThis, "__PSTDIO_CONFIG__");
});

const serveProjectSetup = (setupError: string | null = null) => {
  const calls: { method: string; body: unknown }[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      if (new URL(request.url).pathname === "/v1/account") return Response.json({ cloudProjects: [] });
      calls.push({ method: request.method, body: request.method === "POST" ? await request.json() : undefined });
      if (request.method === "POST") return Response.json({ id: "project", name: "研究" }, { status: 201 });
      return Response.json({
        items: [{ is_default: true, setup_error: setupError, provider_state: "ready", root_path: "/notes/研究" }],
        nextCursor: null,
      });
    },
  });
  servers.push(server);
  Object.defineProperty(globalThis, "__PSTDIO_CONFIG__", {
    configurable: true,
    value: { apiBaseUrl: server.url.origin },
  });
  return calls;
};

test("opens a folder through server-owned initialization and verifies its workspace", async () => {
  const calls = serveProjectSetup();
  expect(await getProjectCreation().open("/notes/研究")).toMatchObject({ id: "project" });
  expect(calls.filter(({ method }) => method === "POST")).toHaveLength(1);
  expect(calls[0]!.body).toEqual({
    initial_workspace: { provider_id: "pstdio.root", params: { path: "/notes/研究" } },
  });
});

test("keeps a failed folder setup available for retry instead of opening it as ready", async () => {
  serveProjectSetup("Extension setup failed");
  await expect(getProjectCreation().open("/notes/研究")).rejects.toThrow("Extension setup failed");
});

test("previews an acknowledged project for onboarding while preserving a later setup failure", async () => {
  const originalFetch = globalThis.fetch;
  const checkProject = Promise.withResolvers<Response>();
  let checks = 0;
  Object.defineProperty(globalThis, "__PSTDIO_CONFIG__", {
    configurable: true,
    value: { apiBaseUrl: "https://project-setup.test" },
  });
  globalThis.fetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    if (pathname === "/v1/account") return Response.json({ cloudProjects: [] });
    if (request.method === "POST" && pathname === "/v1/projects") {
      expect(request.headers.get("prefer")).toBe("respond-async");
      return Response.json({ id: "project", name: "Notes", created: true, setupPending: true }, { status: 201 });
    }
    if (pathname.endsWith("/retry-setup")) return Response.json({});
    if (pathname === "/v1/projects/project") {
      if (++checks === 1) return checkProject.promise;
      return Response.json({ id: "project" });
    }
    if (pathname !== "/v1/projects/project/workspaces") return new Response(null, { status: 404 });
    return Response.json({
      items: [
        {
          is_default: true,
          setup_error: checks > 2 ? null : "Could not set up the folder",
          provider_state: "ready",
          root_path: "/notes",
        },
      ],
      nextCursor: null,
    });
  }, originalFetch);
  try {
    const creation = getProjectCreation();
    const available = Promise.withResolvers<unknown>();
    const opening = creation.open("/notes", undefined, available.resolve);
    expect(await Promise.race([available.promise, opening])).toMatchObject({
      id: "project",
      created: true,
      setupPending: true,
    });
    expect(creation.read().pending[0]?.intent).toBe("/notes");
    expect(creation.ownsProjectSetup("project")).toBe(true);
    checkProject.resolve(Response.json({ id: "project", setupPending: true }));
    await expect(opening).rejects.toThrow("Could not set up the folder");
    expect(checks).toBe(2);
    expect(creation.read().recovery[0]?.draft).toMatchObject({
      project: { id: "project", created: true },
      setupFailed: true,
    });
    expect(await creation.open("/notes")).toMatchObject({ id: "project", created: true });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("retains the acknowledged project when its readiness read times out", async () => {
  const calls: string[] = [];
  let failRead = true;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/v1/account") return Response.json({ cloudProjects: [] });
      calls.push(`${request.method} ${url.pathname}`);
      if (request.method === "POST")
        return Response.json({ id: "project", name: "研究", created: true }, { status: 201 });
      if (failRead) {
        failRead = false;
        return Response.json({ error: "Workspace read interrupted" }, { status: 503 });
      }
      expect(url.pathname).toBe("/v1/projects/project/workspaces");
      return Response.json({
        items: [{ is_default: true, provider_state: "ready", root_path: "/notes/研究" }],
        nextCursor: null,
      });
    },
  });
  servers.push(server);
  Object.defineProperty(globalThis, "__PSTDIO_CONFIG__", {
    configurable: true,
    value: { apiBaseUrl: server.url.origin },
  });

  const owner = getProjectCreation();
  const first = owner.open("/notes/研究");
  expect(owner.read().pending).toMatchObject([{ intent: "/notes/研究" }]);
  await expect(first).rejects.toThrow("Workspace read interrupted");
  expect(owner.read().recovery[0]).toMatchObject({
    status: "unconfirmed",
    draft: { path: "/notes/研究", project: { id: "project", name: "研究" } },
  });
  expect(await getProjectCreation().open("/notes/研究")).toMatchObject({ id: "project", name: "研究", created: true });
  expect(calls).toEqual([
    "POST /v1/projects",
    "GET /v1/projects/project/workspaces",
    "GET /v1/projects/project/workspaces",
  ]);
  expect(owner.read()).toEqual({ pending: [], recovery: [] });
});

test("only the owning team can resume a retained folder receipt", async () => {
  const calls: string[] = [];
  const path = "/notes/team";
  const team = { teamAccountId: "team-a", name: "Team notes" };
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/v1/account") return Response.json({ cloudProjects: [] });
      calls.push(`${request.method} ${url.pathname}`);
      if (request.method === "POST") {
        expect(await request.json()).toEqual({
          ...team,
          initial_workspace: { provider_id: "pstdio.root", params: { path } },
        });
        return Response.json({ id: "team-project", name: team.name }, { status: 201 });
      }
      if (calls.length === 2) return Response.json({ error: "Workspace read interrupted" }, { status: 503 });
      expect(url.pathname).toBe("/v1/projects/team-project/workspaces");
      return Response.json({
        items: [{ is_default: true, provider_state: "ready", root_path: path }],
        nextCursor: null,
      });
    },
  });
  servers.push(server);
  Object.defineProperty(globalThis, "__PSTDIO_CONFIG__", {
    configurable: true,
    value: { apiBaseUrl: server.url.origin },
  });

  const creation = getProjectCreation();
  await expect(creation.open(path, team)).rejects.toThrow("Workspace read interrupted");
  expect(submittedLabel("project", "team-project", team.name)).toBeUndefined();
  expect(projectCreationPresentation(creation.read(), team.teamAccountId)).toMatchObject({ name: team.name, path });
  expect(projectCreationPresentation(creation.read()).path).toBeUndefined();
  expect(projectCreationPresentation(creation.read(), "team-b").path).toBeUndefined();
  await expect(creation.open(path)).rejects.toThrow("pending change for another account");
  await expect(creation.open(path, { ...team, teamAccountId: "team-b" })).rejects.toThrow(
    "pending change for another account",
  );
  const workbench = createWorkbench();
  try {
    workbench.registerModule(createProjectsModule());
    const source = creation.read().recovery[0]!.sourceCommand!;
    await workbench.commands.executeCommand(source.id, source.args);
    const overlay = workbench.layout
      .getLayout()
      .regions.overlay.widgets.find(({ viewId }) => viewId === dashboardWidgetIds.createProject);
    const teamAccountId = overlay?.pageContext?.params?.teamAccountId;
    expect(teamAccountId).toBe(team.teamAccountId);
    const recoveredTeam = typeof teamAccountId === "string" ? teamAccountId : undefined;
    const recovered = projectCreationPresentation(creation.read(), recoveredTeam);
    expect(recovered).toMatchObject({ name: team.name, path });
    await expect(
      creation.open(recovered.path!, { teamAccountId: recoveredTeam!, name: recovered.name! }),
    ).resolves.toMatchObject({ id: "team-project", name: team.name });
    expect(submittedLabel("project", "team-project", team.name)).toBe(team.name);
  } finally {
    await workbench.dispose();
  }
  expect(calls).toEqual([
    "POST /v1/projects",
    "GET /v1/projects/team-project/workspaces",
    "GET /v1/projects/team-project/workspaces",
  ]);
});
