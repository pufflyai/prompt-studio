import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNativeAccount } from "./native-account";
import { createNativeStore } from "./native-store";
import { createProjectPrivateData } from "./project-private-data";

test("enrollment and background activation cannot bypass private data while its extension is absent", async () => {
  const root = await mkdtemp(join(tmpdir(), "private-enrollment-"));
  let published = false;
  let enrollments = 0;
  const manager = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/v1/account") return Response.json({ features: { relay: true } });
      if (url.pathname === "/v1/teams") return Response.json([]);
      if (url.pathname === "/v1/workbenches") return Response.json(published ? [{ workbenchId: "project" }] : []);
      if (url.pathname === "/v1/workbenches/project") {
        enrollments++;
        return Response.json({ ok: true });
      }
      return Response.json({ ok: true });
    },
  });
  const file = join(root, "native-account.json");
  const account = createNativeAccount({
    file,
    environment: { get: async () => ({ environmentId: "device" }) },
    projects: { get: async (id) => ({ id, name: "Synthetic local project" }) as never },
  });
  const privateData = createProjectPrivateData({
    accountFile: file,
    deviceId: async () => "device",
    isLocal: async () => true,
  });
  const connections: string[][] = [];
  try {
    await account.registerLocalProject("project");
    await privateData.storage("project", "example.uninstalled").write("owner", "synthetic private provenance");
    await createNativeStore(file).save({
      accountId: "account",
      deviceId: "device",
      token: "synthetic-token",
      managerOrigin: manager.url.origin,
      relayOrigin: manager.url.origin,
    });
    await expect(account.syncProject("project")).rejects.toThrow("private data");
    expect(enrollments).toBe(0);
    published = true;
    account.start(
      async (next) => {
        connections.push(next.map((row) => row.workbenchId));
      },
      async () => ({ state: "synced", offlineReady: true }),
      async () => {},
    );
    await account.refresh();
    expect(connections.flat()).not.toContain("project");
    await privateData.delete("project", true);
    await account.refresh();
    expect(connections.at(-1)).toContain("project");
    await expect(privateData.storage("project", "example.uninstalled").write("owner", "late")).rejects.toThrow();
  } finally {
    await account.close();
    await manager.stop(true);
    await rm(root, { recursive: true, force: true });
  }
});
