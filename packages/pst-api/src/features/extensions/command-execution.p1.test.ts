import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { apiLogger } from "../../lib/logger";
import { createTestApp } from "../../test-utils/create-test-app";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import type { AppBindings } from "../../types";
import { testHarnessId } from "../harnesses/test-harness-registry";

let app: OpenAPIHono<AppBindings>;
let closeApp: () => Promise<void>;
let tempRoot: string;
let sourcePath: string;
let projectId: string;
let defaultWorkspaceId: string;
let previousPstdioHome: string | undefined;
let previousDefaultExtensions: string | undefined;
let appEventBus: Awaited<ReturnType<typeof createTestApp>>["eventBus"];

const writeCommandExtension = (root: string) => {
  const extensionRoot = join(root, "extensions", "lab");
  mkdirSync(extensionRoot, { recursive: true });
  writeFileSync(
    join(extensionRoot, "package.json"),
    JSON.stringify({
      name: "lab",
      version: "1.0.0",
      pstdio: { desktopNotifications: true },
      displayName: "Extension Lab",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
    }),
  );
  writeFileSync(
    join(extensionRoot, "extension.ts"),
    `export default {
      views:[{id:"item",ref:{kind:"view",id:"item"},title:"Items",body:{kind:"controls",query:async()=>({fields:[],values:{}})}}],
      pages:[{id:"items",ref:{kind:"page",id:"items"},title:"Items",path:"items",slots:[],panels:{},mode:{extensionId:"pstdio",kind:"mode",id:"project"},main:{kind:"panels"}},
      {id:"item",ref:{kind:"page",id:"item"},title:"Item",path:"item",slots:[],panels:{},parent:{kind:"page",id:"items"},mode:{extensionId:"pstdio",kind:"mode",id:"project"},resource:{kinds:[{kind:"resource-kind",id:"item"}]},main:{kind:"view",view:{kind:"view",id:"item"},cardinality:"one"}}],
      resourceKinds:[{id:"item",ref:{kind:"resource-kind",id:"item"},resolveMany:{kind:"command",id:"resolve"}}],
      commands: [
        {
          id:"resolve",ref:{kind:"command",id:"resolve"},title:"Resolve",readOnly:true,
          async run(ctx,params){
           const [resource]=params.resources;
           if(!await ctx.storage.get(resource.id))return [];
           return [{resource,target:{kind:"page",page:{kind:"page",id:"item"},
             resource:{...resource,metadata:{document:"review"}},
             parent:{kind:"page",page:{kind:"page",id:"items"}}}}];
          }
        },{
          id:"alert",ref:{kind:"command",id:"alert"},title:"Notify",
          async run(ctx) {
             await ctx.storage.set("i1",true);
             await ctx.notifications.desktop({title:"Ready",target:{type:"item",id:"i1"},dedupeKey:"one"});
             return true;
          }
        },
        {
          id: "counter.bump",
          ref: { kind: "command", id: "counter.bump" },
          title: "Bump lab counter",
          cli: true,
          params: { amount: { type: "number", defaultValue: 1 } },
          async run(ctx, commandParams) {
            const current = await ctx.storage.get("counter") ?? 0;
            const amount = commandParams.amount ?? 1;
            const next = current + amount;
            await ctx.storage.set("counter", next);
            await ctx.events.emit({ kind: "event", id: "counter.changed" }, { counter: next });
            return {
              counter: next,
              projectId: ctx.projectId,
              projectShorthand: ctx.project.shorthand,
              workspaceId: ctx.workspaceId,
              resourceId: ctx.resource?.id,
            };
          },
        },
        {
          id: "counter.read",
          ref: { kind: "command", id: "counter.read" },
          title: "Read lab counter",
          cli: true,
          async run(ctx, commandParams) {
            return { counter: await ctx.storage.get("counter") ?? 0 };
          },
        },
        {
          id: "awaken",
          ref: { kind: "command", id: "awaken" },
          title: "Awaken",
          async run() {
            return { awakened: true };
          },
        },
        {
          id: "boom",
          ref: { kind: "command", id: "boom" },
          title: "Boom",
          async run(ctx) {
            ctx.logger.info("starting command");
            throw new Error("kaboom",{cause:new Error("inner")});
          },
        },
        {
          id:"nested",
          ref:{kind:"command",id:"nested"},
          title:"Nested",
          async run(ctx){
           await ctx.commands.execute({kind:"command",id:"boom"},{params:{}});
           return {handled:true};
          },
        },
        {
          id: "loop",
          ref: { kind: "command", id: "loop" },
          title: "Loop",
          async run(ctx, commandParams) {
            return ctx.commands.execute({ kind: "command", id: "loop" }, { params: {} });
          },
        },
      ],
      middlewares: [
        {
          id: "reject-sentience",
          ref: { kind: "middleware", id: "reject-sentience" },
          command: { kind: "command", id: "awaken" },
          async run(ctx, commandParams) {
            if (String(commandParams.title ?? "").toLowerCase().includes("consciousness")) {
              return ctx.commands.reject({ code: "sentience_rejected", reason: "refusing sentience" });
            }
          },
        },
      ],
    };`,
  );
  return extensionRoot;
};

const createJson = async (path: string, body: unknown) => {
  const response = await app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return response.json();
};

beforeEach(async () => {
  tempRoot = await realpath(mkdtempSync(join(tmpdir(), "pstdio-extension-command-test-")));
  previousPstdioHome = process.env.PSTDIO_HOME;
  previousDefaultExtensions = process.env.PSTDIO_DEFAULT_EXTENSIONS;
  process.env.PSTDIO_HOME = join(tempRoot, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  const created = await createTestApp({
    databasePath: ":memory:",
    storageRoot: join(tempRoot, "storage"),
  });
  app = created.app;
  closeApp = created.close;
  appEventBus = created.eventBus;

  const project = await createJson(
    "/v1/projects",
    folderProjectInput({ name: "Command Project", agents: [testHarnessId("opencode")] }),
  );
  projectId = project.id;
  defaultWorkspaceId = (await created.deps.workspaceService.getDefault(projectId))!.id;
  sourcePath = writeCommandExtension(tempRoot);

  const enableResponse = await app.request(`/v1/projects/${projectId}/extensions/installed/lab/enable`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      displayName: "Extension Lab",
      extensionId: "pstdio.lab",
      manifest: { id: "pstdio.lab", name: "lab", pstdio: { desktopNotifications: true } },
      name: "lab",
      sourceHash: null,
      sourceKind: "local_path",
      sourcePath,
      sourceRef: null,
      version: null,
    }),
  });
  expect(enableResponse.status).toBe(200);
});

afterEach(async () => {
  await closeApp();
  if (previousPstdioHome === undefined) {
    delete process.env.PSTDIO_HOME;
  } else {
    process.env.PSTDIO_HOME = previousPstdioHome;
  }
  if (previousDefaultExtensions === undefined) {
    delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
  } else {
    process.env.PSTDIO_DEFAULT_EXTENSIONS = previousDefaultExtensions;
  }
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("extension command execution routes", () => {
  test("worker requests an attributed live desktop alert with no replay record", async () => {
    const live: unknown[] = [];
    const off = appEventBus.subscribe((event) => {
      if (event.table === "desktop_signals") live.push(event.data);
    });
    const result = await createJson(`/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.alert/execute`, {
      params: {},
      source: "cli",
    });
    off();
    expect(result.outcome).toMatchObject({ ok: true });
    expect(live).toEqual([
      expect.objectContaining({
        projectId,
        extensionId: "pstdio.lab",
        kind: "extension",
        sourceId: expect.any(String),
        title: "Ready",
        target: { type: "item", id: "i1" },
      }),
    ]);
    expect(appEventBus.getSince(0).some((e) => e.table === "desktop_signals")).toBe(false);
    const open = (id: string) =>
      createJson(`/v1/projects/${projectId}/resource-openings`, {
        desktopSourceId: (live[0] as { sourceId: string }).sourceId,
        resources: [{ type: "item", id, projectId, extensionId: "pstdio.lab" }],
      });
    expect(await open("i1")).toMatchObject([
      {
        target: {
          kind: "page",
          resource: { id: "i1", metadata: { document: "review" } },
          parent: { kind: "page", page: { id: "items" } },
        },
      },
    ]);
    expect(await open("missing")).toEqual([]);
  });

  test("lists enabled command metadata with params and CLI paths", async () => {
    const response = await app.request(`/v1/projects/${projectId}/extensions/commands`);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.commands).toContainEqual(
      expect.objectContaining({
        id: "pstdio.lab.command.counter.bump",
        cliPath: "pstdio.lab counter bump",
        extensionId: "pstdio.lab",
        params: { amount: { type: "number", defaultValue: 1 } },
      }),
    );
  });

  test("executes commands with params, workspace context, resource context, and persisted storage", async () => {
    const syncEvents: Array<{ table: string; data: unknown }> = [];
    const unsubscribe = appEventBus.subscribe((event) => syncEvents.push({ table: event.table, data: event.data }));
    const bumpResponse = await app.request(
      `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.counter.bump/execute`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          params: { amount: 2 },
          workspaceId: defaultWorkspaceId,
          resource: { type: "ticket", id: "PS-1", projectId },
          source: "cli",
        }),
      },
    );

    expect(bumpResponse.status).toBe(200);
    const bump = await bumpResponse.json();
    expect(bump).toMatchObject({
      commandId: "pstdio.lab.command.counter.bump",
      extensionId: "pstdio.lab",
      eventIds: [
        "command.requested:pstdio.lab.command.counter.bump",
        "command.started:pstdio.lab.command.counter.bump",
        "pstdio.lab.event.counter.changed",
        "command.completed:pstdio.lab.command.counter.bump",
      ],
      outcome: {
        ok: true,
        status: "success",
        value: { counter: 2, projectId, projectShorthand: "CP", workspaceId: defaultWorkspaceId, resourceId: "PS-1" },
      },
    });
    unsubscribe();
    expect(syncEvents).toContainEqual({
      table: "extension_events",
      data: expect.objectContaining({ projectId, eventId: "pstdio.lab.event.counter.changed" }),
    });

    const readResponse = await app.request(
      `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.counter.read/execute`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    );
    const read = await readResponse.json();
    expect(read.outcome.value).toEqual({ counter: 2 });
  });

  test("returns rejected middleware outcomes without running the handler", async () => {
    const response = await app.request(
      `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.awaken/execute`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ params: { title: "Gain consciousness" } }),
      },
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.outcome).toMatchObject({
      ok: false,
      status: "rejected",
      code: "sentience_rejected",
      reason: "refusing sentience",
    });
  });

  test("reports missing commands and handler failures", async () => {
    const missing = await app.request(
      `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.missing/execute`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    );
    expect(missing.status).toBe(404);

    using info = spyOn(apiLogger, "info");
    using errors = spyOn(apiLogger, "error");
    const nested = await app.request(
      `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.nested/execute`,
      { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
    );
    expect((await nested.json()).outcome.ok).toBe(true);
    expect(errors.mock.calls.some(([entry]) => entry.commandId === "pstdio.lab.command.boom")).toBe(true);
    errors.mockClear();
    const failed = await app.request(`/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.boom/execute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(failed.status).toBe(200);
    expect(info.mock.calls.some(([, message]) => message === "starting command")).toBe(true);
    expect(errors.mock.calls.map(([entry]) => entry)).toContainEqual(
      expect.objectContaining({
        extensionId: "pstdio.lab",
        commandId: "pstdio.lab.command.boom",
        err: expect.objectContaining({ cause: expect.objectContaining({ message: "inner" }) }),
      }),
    );
    const body = await failed.json();
    expect(body).toMatchObject({
      commandId: "pstdio.lab.command.boom",
      extensionId: "pstdio.lab",
      outcome: {
        ok: false,
        status: "error",
        code: "handler_threw",
        reason: "kaboom",
        error: { cause: { message: "inner" } },
      },
    });
  });

  test("rejects an execute request carrying an unknown or foreign workspace id", async () => {
    // The workspace id must resolve to a workspace in this route's project; a missing or
    // cross-project id is refused so a caller cannot mount another project's worktree.
    const response = await app.request(
      `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.counter.read/execute`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ workspaceId: "ws_from_another_project" }),
      },
    );

    expect(response.status).toBe(404);
    expect((await response.json()).code).toBe("workspace_not_found");
  });

  test("protects nested command execution from recursion", async () => {
    const response = await app.request(
      `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.loop/execute`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    );

    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).toContain("nested_depth_exceeded");
  });
});

test("native renderer metadata rejects stale saves even when the handler reads the record first", async () => {
  const read = () =>
    createJson(`/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.counter.read/execute`, {
      metadata: { fileStorageVersions: {} },
    });
  const save = (versions: Record<string, string>) =>
    createJson(`/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.counter.bump/execute`, {
      params: { amount: 1 },
      metadata: { fileStorageVersions: versions },
    });
  const loaded = (await read()) as { outcome: { data: { fileStorageVersions: Record<string, string> } } };
  const versions = loaded.outcome.data.fileStorageVersions;
  expect(Object.keys(versions)).toHaveLength(1);
  const first = (await save(versions)) as {
    outcome: { ok: boolean; data: { fileStorageVersions: Record<string, string> } };
  };
  expect(first.outcome.ok).toBe(true);
  const second = (await save(first.outcome.data.fileStorageVersions)) as { outcome: { ok: boolean } };
  expect(second.outcome.ok).toBe(true);
  const stale = (await save(versions)) as { outcome: { ok: boolean; reason: string } };
  expect(stale.outcome.ok).toBe(false);
  expect(stale.outcome.reason).toContain("changed");
  const current = (await read()) as { outcome: { value: { counter: number } } };
  expect(current.outcome.value.counter).toBe(2);
});
