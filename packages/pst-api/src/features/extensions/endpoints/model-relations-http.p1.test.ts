import { expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { defineCommand } from "@pstdio/sdk/extensions";
import { recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import type { RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { createSqliteProjectsAppService } from "pstdio-db/sqlite";
import { createAppRecordsBindings } from "../../../app-records-bindings";
import type { AppBindings } from "../../../types";
import { recordRuntimeFixture } from "../project-runtime-record-models.fixture";
import { createWorkspaceContextFixture } from "../workspace-context.test-fixture";
import { executeExtensionCommandHandler, executeExtensionCommandRoute } from "./execute-extension-command";

const bundle: RecordReadModelBundle = {
  id: "review-pairs",
  version: 1,
  models: {
    requests: {
      kinds: ["review-request"],
      fields: {
        logical: { type: "string", role: "key", path: ["id"] },
        answered: {
          type: "number",
          derive: {
            kind: "condition",
            cases: [{ when: { relation: "outcome", where: { field: "kind", op: "eq", value: "answered" } }, value: 1 }],
            otherwise: 0,
          },
        },
      },
      relations: { outcome: { model: "outcomes", on: [{ sourceField: "logical", targetField: "key" }] } },
    },
    outcomes: {
      kinds: ["review-outcome"],
      fields: {
        key: {
          type: "string",
          role: "key",
          derive: { kind: "itemKey", prefix: "review-outcome/", codec: "utf16hex-v1" },
        },
        kind: { type: "string", role: "key", path: ["kind"] },
      },
    },
  },
  plans: {
    page: {
      model: "requests",
      fields: ["logical", "answered"],
      orderBy: [{ field: "logical", direction: "asc" }],
      summaries: { counts: { metrics: { answered: { operation: "sum", field: "answered" } } } },
    },
  },
};

test("HTTP commands use actual catalog relation declarations and SQLite settings/Records state", async () => {
  const f = await recordRuntimeFixture();
  const host = await createWorkspaceContextFixture({ publisher: "pstdio", name: "planner" });
  try {
    const storage = f.source.definition.storage;
    if (!storage || !("kinds" in storage)) throw new Error("Expected the fixture's record storage declaration");
    storage.kinds = { "review-request": {}, "review-outcome": {} };
    storage.readModels = [bundle];
    f.source.definition.commands = [
      defineCommand({
        id: "reviews",
        title: "Read reviews",
        readOnly: true,
        async run(ctx) {
          const models = ctx.storage.records.readModels;
          const prepared = await models.prepare({ bundle: "review-pairs" });
          const selected = await models.select({ binding: prepared.binding, plan: "page" });
          return {
            rows: (await models.project({ selection: selected.selection })).rows,
            metrics: (await models.summarize({ selection: selected.selection, summary: "counts" })).metrics,
          };
        },
      }),
    ];
    await f.catalog.get("p");
    const records = f.records.forOwner(f.owner);
    await records.commit({
      operationId: "seed-review-pair",
      edits: [
        { id: "review-request/004b", kind: "review-request", replace: { id: "R" } },
        { id: "review-outcome/004b", kind: "review-outcome", replace: { kind: "answered" } },
      ],
    });
    const projects = createSqliteProjectsAppService(f.connection.db);
    Object.assign(host.deps, createAppRecordsBindings({ records: f.records, core: f.core }), {
      extensionApiMode: recordsExtensionApi,
      extensionRuntimeCatalog: f.catalog,
      projectService: { ...host.deps.projectService, get: projects.get },
      workspaceService: { ...host.deps.workspaceService, getDefault: async () => null },
    });
    const app = new OpenAPIHono<AppBindings>();
    app.openapi(executeExtensionCommandRoute, executeExtensionCommandHandler(host.deps));
    const read = async () => {
      const response = await app.request("/projects/p/extensions/commands/pstdio.planner.command.reviews/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requireReadOnly: true }),
      });
      expect(response.status).toBe(200);
      return response.json();
    };
    expect(await read()).toMatchObject({
      outcome: {
        ok: true,
        value: {
          rows: [{ id: "review-request/004b", fields: { logical: "R", answered: 0 } }],
          metrics: { answered: 0 },
        },
      },
    });
    await records.commit({
      operationId: "answer-payload-key",
      edits: [{ id: "review-outcome/0052", kind: "review-outcome", replace: { kind: "answered" } }],
    });
    expect(await read()).toMatchObject({
      outcome: {
        ok: true,
        value: {
          rows: [{ id: "review-request/004b", fields: { logical: "R", answered: 1 } }],
          metrics: { answered: 1 },
        },
      },
    });
  } finally {
    await f.close();
    await host.cleanup();
  }
});
