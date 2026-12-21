import { expect } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectRejection } from "../../test-utils/expect-rejection";
import { testAccountHost } from "./account-host.test-fixture";
import { createNativeStore } from "./native-store";
import { createProjectCopyStore } from "./project-copy-store";

for (const member of [true, false]) {
  testAccountHost(`Make local clears a pending download (still a Cloud member: ${member})`, async (openAccount) => {
    const root = await mkdtemp(join(tmpdir(), "make-pending-copy-local-"));
    const id = "partly-downloaded";
    const other = "still-downloading";
    let enrolled = member;
    let relay = true;
    let refuseRemoval = true;
    let rosterAvailable = true;
    const manager = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === "/v1/account") return Response.json({ features: { relay } });
        if (path === "/v1/workbenches" && !rosterAvailable) return new Response(null, { status: 503 });
        if (path === "/v1/workbenches")
          return Response.json(relay ? (enrolled ? [id, other] : [other]).map((workbenchId) => ({ workbenchId })) : []);
        if (path === `/v1/workbenches/${id}/remove` && request.method === "POST") {
          if (refuseRemoval) return Response.json({ error: "Unavailable" }, { status: 503 });
          enrolled = false;
          rosterAvailable = false;
          return Response.json({ ok: true });
        }
        return new Response(null, { status: 404 });
      },
    });
    const host = await openAccount(root);
    const secondRoot = join(root, "second");
    let second = await openAccount(secondRoot);
    const signIn = async (device: typeof host) => {
      const { environmentId: deviceId } = await device.deps.environmentService.get();
      const account = { accountId: "owner", managerOrigin: manager.url.origin, deviceId };
      const copies = createProjectCopyStore(device.file);
      for (const projectId of [id, other]) {
        await device.projects.create({ id: projectId, name: projectId });
        await copies.write({ ...account, projectId, name: projectId, phase: "downloading" });
      }
      await createNativeStore(device.file).save({
        ...account,
        relayOrigin: manager.url.origin,
        token: "fixture-token",
      });
      await device.account.refresh();
      return { account, copies };
    };
    try {
      const { account, copies } = await signIn(host);
      const remote = await signIn(second);
      relay = false;
      await second.account.refresh();
      expect((await remote.copies.forAccount(remote.account)).map((copy) => copy.projectId)).toEqual([id, other]);
      relay = true;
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
      expect((await copies.roster(account))?.ids).toEqual([other]);

      rosterAvailable = true;
      await second.account.refresh();
      // Discovery started with the old roster may reach the copy store after the new roster was saved.
      await expectRejection(
        second.account.recordCloudDiscovery(
          {
            workbenchId: id,
            accountId: remote.account.accountId,
            environmentId: remote.account.deviceId,
            managerOrigin: manager.url.origin,
            relayOrigin: manager.url.origin,
            renewalGrant: "fixture-token",
          },
          id,
        ),
      ).toThrow(/no longer available to download/);
      await second.close();
      second = await openAccount(secondRoot);
      // A device needs previous confirmed membership to distinguish departure from an unverified partial copy.
      expect((await second.account.projectSyncStatus(id)).state).toBe(member ? "local" : "first-download-incomplete");
      const catalog = await second.account.catalogProjects();
      expect(catalog.projects.some((project) => project.id === id)).toBe(!member);
      expect((await second.projects.get(id))?.name).toBe(id);
    } finally {
      await second.close();
      await host.close();
      await manager.stop(true);
      await rm(root, { recursive: true, force: true });
    }
  });
}
