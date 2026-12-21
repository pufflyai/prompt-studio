import { expect } from "bun:test";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testProjectHome } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { createTestExtensionSource } from "../../extensions/test-utils/create-test-extension-source";
import { legacyStorage } from "../../legacy-storage";

const seed = async (handle: EndpointApp, projectId: string, extensionId: string) => {
  const { deps } = handle;
  if (deps.extensionApiMode.storage === "records") {
    const owner = { projectId, ownerId: extensionId };
    const service = deps.recordsService!;
    await service.registerKinds({ ...owner, kinds: { ticket: { text: ["/description"] } } });
    const records = service.forOwner(owner);
    const description = `Saved ticket\n${"é".repeat(540000)}`;
    const item = { id: "ticket", kind: "ticket" };
    await records.commit({ operationId: "seed", edits: [{ ...item, replace: { description } }] });
    await deps.recordsRecovery!.capture(projectId);
    return {
      async remove() {
        await records.commit({ operationId: "delete", edits: [{ ...item, delete: true }] });
        expect(await records.get(item.id)).toBeUndefined();
      },
      async verify() {
        // Deletions win. Recovery creates a new lifetime for the saved ticket.
        expect(await records.get(item.id)).toBeUndefined();
        const { rows } = await records.query({ kind: item.kind, limit: 2 });
        expect(rows).toHaveLength(1);
        expect(rows[0]!.id).not.toBe(item.id);
        expect(rows[0]!.value.description === description).toBe(true);
      },
    };
  }
  const storage = legacyStorage(deps);
  const { records } = await storage.open({ owner: { workbenchId: projectId, extensionId } });
  await records.commit({ operationId: "seed", edits: [{ recordId: "ticket", replace: "Saved ticket" }] });
  await storage.recovery.capture(projectId);
  return {
    async remove() {
      await records.commit({ operationId: "delete", edits: [{ recordId: "ticket", deleted: true }] });
    },
    async verify() {
      expect((await records.read("ticket")).value).toBe("Saved ticket");
    },
  };
};

testProjectHome(
  "the project API lists recovery points and restores a deleted ticket through the same command used by clients",
  async ({ open, root, mode }) => {
    const handle = await open();
    try {
      await handle.startupSettled;
      const extensionId = "test.example";
      const res = await handle.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: "Recovery" })),
      });
      expect(res.status).toBe(201);
      const project = await res.json();
      const sourcePath = createTestExtensionSource({
        root,
        extensionApiMode: mode,
        name: "example",
        installName: "example",
        displayName: "Example",
      });
      await handle.deps.extensionService.enableInstalledSourceForProject({
        displayName: "Example",
        extensionId,
        installName: "example",
        manifest: {},
        name: "example",
        projectId: project.id,
        sourcePath,
      });
      const ticket = await seed(handle, project.id, extensionId);
      const listed = await handle.app.request(`/v1/projects/${project.id}/recovery-points`);
      expect(listed.status).toBe(200);
      const [target] = await listed.json();
      await ticket.remove();
      const restored = await handle.app.request(`/v1/projects/${project.id}/restore`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hours: target.hours, capturedAt: target.capturedAt, extensionId }),
      });
      expect(restored.status).toBe(200);
      expect(await restored.json()).toEqual({ extensions: [extensionId], records: 1 });
      await ticket.verify();
      const stale = await handle.app.request(`/v1/projects/${project.id}/restore`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hours: target.hours, capturedAt: target.capturedAt }),
      });
      expect(stale.status).toBe(409);
    } finally {
      await handle.close();
    }
  },
  30000,
);

testProjectHome("recovery endpoints reject missing projects and unsupported recovery periods", async ({ open }) => {
  const handle = await open();
  try {
    expect((await handle.app.request("/v1/projects/missing/recovery-points")).status).toBe(404);
    expect(
      (
        await handle.app.request("/v1/projects/missing/restore", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ hours: 30, capturedAt: "2026-10-20T00:00:00Z" }),
        })
      ).status,
    ).toBe(400);
  } finally {
    await handle.close();
  }
});
