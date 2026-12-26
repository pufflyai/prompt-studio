import { expect } from "bun:test";
import { savedViewSettingsId } from "@pstdio/sdk/extensions";
import { WORKSPACES_COLLECTION_ID } from "pst-api-contracts";
import { testWithApp } from "../../test-utils/test-with-app";

testWithApp("saved view queries page in configured order and preserve the separate default", async (open) => {
  const { app, deps, close } = await open();
  try {
    const project = await deps.projectService.create({ name: "Saved view pages" });
    const path = `/v1/projects/${project.id}/boards/${WORKSPACES_COLLECTION_ID}/views`;
    const initial = await (await app.request(`${path}/query`)).json();
    for (let index = 0; index < 52; index++) {
      expect(
        (
          await app.request(path, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ title: `Saved ${index}` }),
          })
        ).status,
      ).toBe(201);
    }
    const firstResponse = await app.request(`${path}/query`);
    expect(firstResponse.status).toBe(200);
    const first = await firstResponse.json();
    expect(first.items).toHaveLength(50);
    const last = await (await app.request(`${path}/query?cursor=${first.nextCursor}`)).json();
    expect(last.items).toHaveLength(initial.items.length + 2);
    expect(last.nextCursor).toBeNull();
    expect(new Set([...first.items, ...last.items].map((item) => item.id)).size).toBe(initial.items.length + 52);
    expect(first.defaultViewId).toBe(initial.defaultViewId);
    expect(initial.defaultViewId).toBe(initial.items[0].id);
    const set = await app.request(`${path}/default`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ viewId: last.items[0].id }),
    });
    expect(set.status).toBe(200);
    expect((await (await app.request(`${path}/query`)).json()).defaultViewId).toBe(last.items[0].id);
    // Model an older installation whose configured default no longer exists.
    if (deps.boardViewsService) {
      const scope = { project_id: project.id, board_id: WORKSPACES_COLLECTION_ID, extension_id: null };
      await deps.boardViewsService.setDefault(scope, "retired-builtin");
    } else {
      const records = deps.recordsService!.forOwner({ projectId: project.id, ownerId: "core" });
      await records.commit({
        operationId: records.ids.create(),
        edits: [
          {
            id: savedViewSettingsId(WORKSPACES_COLLECTION_ID, "view"),
            kind: "view",
            set: { "/defaultViewId": "retired-builtin" },
          },
        ],
      });
    }
    for (const suffix of ["", `?cursor=${first.nextCursor}`]) {
      const page = await (await app.request(`${path}/query${suffix}`)).json();
      expect(page.defaultViewId).toBe(first.items[0].id);
    }
  } finally {
    await close();
  }
});
