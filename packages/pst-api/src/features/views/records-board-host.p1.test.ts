import { expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { WORKSPACES_COLLECTION_ID } from "pst-api-contracts";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { recordRuntimeFixture } from "../extensions/project-runtime-record-models.fixture";
import { createWorkspaceContextFixture } from "../extensions/workspace-context.test-fixture";
import { parseRecordViewAddress } from "./record-view-address";
import { createBoardViewsRoutes } from "./routes";

test("the normal board route selects Records from the host mode and initializes the native workspace view just once", async () => {
  const f = await recordRuntimeFixture();
  const host = await createWorkspaceContextFixture();
  try {
    const deps = {
      ...host.deps,
      extensionApiMode: recordsExtensionApi,
      recordsService: f.records,
      extensionRuntimeCatalog: f.catalog,
    };
    const app = new OpenAPIHono().route("/v1", createBoardViewsRoutes(deps));
    const path = `/v1/projects/p/boards/${WORKSPACES_COLLECTION_ID}/views/query`;
    const response = await app.request(path);
    expect(response.status).toBe(200);
    const { items: views } = await response.json();
    const ref = parseRecordViewAddress("p", views[0].id);
    expect(ref).toMatchObject({ ownerId: "core", kind: "view" });
    const core = f.records.forOwner({ projectId: "p", ownerId: "core" });
    expect((await core.get(ref.id))?.value.boardId).toBe(WORKSPACES_COLLECTION_ID);
    expect((await (await app.request(path)).json()).items).toEqual(views);
  } finally {
    await host.cleanup();
    await f.close();
  }
});
