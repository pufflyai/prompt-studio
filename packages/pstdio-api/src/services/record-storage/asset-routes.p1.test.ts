import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { Hono } from "hono";
import { createExtensionInstancesDBService, createInstalledExtensionSourcesDBService } from "pstdio-db/sqlite";
import { createAssetRoutes } from "../../features/assets/routes";
import { createProjectWork } from "../project-work";
import { createRecordAssetTransferService } from "./asset-service";
import { recordStorageFixture } from "./storage.fixture";

test("HTTP asset transfers use real SQLite installation ownership and resume the Records prefix after restart", async () => {
  const state = await recordStorageFixture();
  try {
    const sources = createInstalledExtensionSourcesDBService(state.connection.db);
    const instances = createExtensionInstancesDBService(state.connection.db);
    const source = await sources.register({
      install_name: "files",
      extension_id: state.owner.ownerId,
      display_name: "Files",
      source_kind: "local_path",
      source_path: state.root,
    });
    const instance = await instances.create({
      installed_extension_id: source.id,
      scope_type: "project",
      scope_id: "p",
    });
    const createApp = () =>
      new Hono().route(
        "/",
        createAssetRoutes({
          assetTransferService: createRecordAssetTransferService({
            records: state.records,
            storageRoot: `${state.root}/bytes`,
            projectWork: createProjectWork(),
          }),
          extensionService: {
            async getProjectExtensionInstance(projectId, id) {
              if (!state.local.projects.get(projectId)) return null;
              const found = await instances.get(id);
              if (!found || found.scope_type !== "project" || found.scope_id !== projectId || !found.enabled)
                return null;
              const installedSource = await sources.get(found.installed_extension_id);
              return installedSource ? { installedSource } : null;
            },
          },
        }),
      );
    let app = createApp();
    const base = `/projects/p/extensions/${encodeURIComponent(instance.id)}`;
    const path = `${base}/asset-transfers/upload`;
    const expected = {
      sha256: createHash("sha256").update("abcdef").digest("hex"),
      byteLength: 6,
      mediaType: "text/plain",
    };
    const json = (url: string, body: unknown, method = "POST") =>
      app.request(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const append = (offset: number, body: string) =>
      app.request(`${path}/content?offset=${offset}`, {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body,
      });
    expect(await (await json(path, { expected }, "PUT")).json()).toMatchObject({
      status: "staging",
      uploadedByteLength: 0,
    });
    expect(await (await append(0, "abc")).json()).toMatchObject({ status: "staging", uploadedByteLength: 3 });
    expect((await json(`${path}/complete`, {})).status).toBe(422);
    await state.reopen();
    app = createApp();
    expect(await (await app.request(path)).json()).toMatchObject({ status: "staging", uploadedByteLength: 3 });
    expect((await append(0, "abc")).status).toBe(409);
    expect((await append(3, "def")).status).toBe(200);
    expect(await (await json(`${path}/complete`, {})).json()).toEqual({
      status: "complete",
      operationId: "upload",
      asset: expected,
    });
    const content = `${base}/assets/${expected.sha256}/content?${new URLSearchParams({ byteLength: "6", mediaType: "text/plain" })}`;
    expect(await (await app.request(content)).text()).toBe("abcdef");
    expect((await json(path, { expected: { ...expected, mediaType: "other" } }, "PUT")).status).toBe(409);
    expect((await app.request(content.replace("/projects/p/", "/projects/q/"))).status).toBe(404);
    expect((await app.request(content.replace(encodeURIComponent(instance.id), "unknown"))).status).toBe(404);
    const cancelled = `${base}/asset-transfers/cancelled`;
    await json(cancelled, { expected: { ...expected, sha256: "0".repeat(64) } }, "PUT");
    expect(await (await app.request(cancelled, { method: "DELETE" })).json()).toMatchObject({ status: "cancelled" });
    expect(
      (
        await app.request(`${cancelled}/content?offset=0`, {
          method: "POST",
          headers: { "content-type": "application/octet-stream" },
          body: "abcdef",
        })
      ).status,
    ).toBe(409);
  } finally {
    await state.close();
  }
});
