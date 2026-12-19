import { expect, spyOn, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { defineCommand } from "@pstdio/sdk/extensions";
import { recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { createSqliteProjectsAppService } from "pstdio-db/sqlite";
import { ReadModelEngine } from "pstdio-records";
import { createAppRecordsBindings } from "../../../app-records-bindings";
import type { AppBindings } from "../../../types";
import { recordRuntimeFixture } from "../project-runtime-record-models.fixture";
import { createWorkspaceContextFixture } from "../workspace-context.test-fixture";
import { executeExtensionCommandHandler, executeExtensionCommandRoute } from "./execute-extension-command";

test("HTTP cancellation reaches a declared model read and drains its invocation binding", async () => {
  const f = await recordRuntimeFixture();
  const host = await createWorkspaceContextFixture({ publisher: "pstdio", name: "planner" });
  const cancellation = new AbortController();
  const entered = Promise.withResolvers<AbortSignal>();
  let published = 0;
  let bindingClosed = false;
  let running: Promise<Response> | undefined;
  let restore = () => {};
  try {
    f.source.definition.commands = [
      defineCommand({
        id: "read",
        title: "Read model",
        readOnly: true,
        async run(ctx) {
          const models = ctx.storage.records.readModels;
          const prepared = await models.prepare({ bundle: "tasks" });
          const selected = await models.select({ binding: prepared.binding, plan: "all" });
          const page = await models.project({ selection: selected.selection, limit: 1 });
          published++;
          return page;
        },
      }),
    ];
    await f.catalog.get("p");
    await f.records.forOwner(f.owner).commit({
      operationId: "seed",
      edits: [{ id: "one", kind: "task", replace: { position: "a" } }],
    });
    const prepare = ReadModelEngine.prototype.prepareRevision;
    const preparedSpy = spyOn(ReadModelEngine.prototype, "prepareRevision").mockImplementation(async function (
      this: ReadModelEngine,
      ...args
    ) {
      const prepared = await prepare.apply(this, args);
      return {
        ...prepared,
        async close() {
          await prepared.close();
          bindingClosed = true;
        },
      };
    });
    const project = ReadModelEngine.prototype.project;
    const projectSpy = spyOn(ReadModelEngine.prototype, "project").mockImplementation(async function (
      this: ReadModelEngine,
      input,
      options,
    ) {
      const signal = options?.signal;
      if (!signal) throw new Error("A public model read requires its cancellation signal");
      entered.resolve(signal);
      if (!signal.aborted)
        await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      return project.call(this, input, options);
    });
    restore = () => {
      projectSpy.mockRestore();
      preparedSpy.mockRestore();
    };
    const projects = createSqliteProjectsAppService(f.connection.db);
    Object.assign(host.deps, createAppRecordsBindings({ records: f.records, core: f.core }), {
      extensionApiMode: recordsExtensionApi,
      extensionRuntimeCatalog: f.catalog,
      projectService: { ...host.deps.projectService, get: projects.get },
      workspaceService: { ...host.deps.workspaceService, getDefault: async () => null },
    });
    const app = new OpenAPIHono<AppBindings>();
    app.openapi(executeExtensionCommandRoute, executeExtensionCommandHandler(host.deps));
    running = Promise.resolve(
      app.request(
        new Request("http://localhost/projects/p/extensions/commands/pstdio.planner.command.read/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requireReadOnly: true }),
          signal: cancellation.signal,
        }),
      ),
    );
    const readSignal = await Promise.race([
      entered.promise,
      running.then(async (response) => {
        throw new Error(`Command completed before the model read: ${response.status} ${await response.text()}`);
      }),
    ]);
    cancellation.abort(new Error("Request ended"));
    await running;
    expect(readSignal.aborted).toBe(true);
    expect(bindingClosed).toBe(true);
    expect(published).toBe(0);
  } finally {
    cancellation.abort();
    restore();
    await f.close();
    await host.cleanup();
    await running?.catch(() => {});
  }
});
