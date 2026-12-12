import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAccountHostFixture } from "./native-host.fixture";
import { createNativeStore } from "./native-store";
import { createProjectCopyStore } from "./project-copy-store";

test.each([true, false])("Make local clears a pending download (still a Cloud member: %s)", async (member) => {
  const root = await mkdtemp(join(tmpdir(), "make-pending-copy-local-"));
  const id = "partly-downloaded";
  const other = "still-downloading";
  let enrolled = member;
  let refuseRemoval = true;
  const manager = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/v1/account") return Response.json({ features: { relay: true } });
      if (path === "/v1/workbenches")
        return Response.json((enrolled ? [id, other] : [other]).map((workbenchId) => ({ workbenchId })));
      if (path === `/v1/workbenches/${id}/remove` && request.method === "POST") {
        if (refuseRemoval) return Response.json({ error: "Unavailable" }, { status: 503 });
        enrolled = false;
        return Response.json({ ok: true });
      }
      return new Response(null, { status: 404 });
    },
  });
  const host = await createAccountHostFixture(root);
  try {
    const { environmentId: deviceId } = await host.deps.environmentService.get();
    const account = { accountId: "owner", managerOrigin: manager.url.origin, deviceId };
    const copies = createProjectCopyStore(host.file);
    for (const projectId of [id, other]) {
      await host.projects.create({ id: projectId, name: projectId });
      await copies.write({ ...account, projectId, name: projectId, phase: "downloading" });
    }
    await createNativeStore(host.file).save({ ...account, relayOrigin: manager.url.origin, token: "fixture-token" });
    await host.account.refresh();
    const stop = () => host.app.request(`/v1/account/projects/${id}`, { method: "DELETE" });
    expect((await stop()).ok).toBe(false);
    expect((await host.account.projectSyncStatus(id)).state).toBe("first-download-incomplete");
    refuseRemoval = false;
    expect((await stop()).ok).toBe(true);
    expect((await host.account.projectSyncStatus(id)).state).toBe("local");
    expect((await host.account.catalogProjects()).projects.map((entry) => [entry.id, entry.presence])).toEqual([
      [other, "downloading"],
    ]);
    expect((await copies.forAccount(account)).map((copy) => copy.projectId)).toEqual([other]);
    expect((await host.projects.get(id))?.name).toBe(id);
  } finally {
    await host.close();
    await manager.stop(true);
    await rm(root, { recursive: true, force: true });
  }
});
