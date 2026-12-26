import { expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createMemoryConnectionSecretStore } from "./features/extensions/connection-secret-store";
import { createTestExtensionSource } from "./features/extensions/test-utils/create-test-extension-source";
import { testProjectHome } from "./test-utils/test-project-home";

testProjectHome("opens the app while extension connection cleanup is still pending", async ({ open }) => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const opening = open({
    connectionSecretStore: {
      ...createMemoryConnectionSecretStore(),
      listRefs: async () => {
        entered.resolve();
        await release.promise;
        return [];
      },
    },
  });
  try {
    await entered.promise;
    const handle = await Promise.race([opening, Bun.sleep(1_000).then(() => null)]);
    expect(handle).not.toBeNull();
    expect((await handle!.app.request("/v1/projects/query")).status).toBe(200);
    let closed = false;
    const closing = handle!.close().then(() => {
      closed = true;
    });
    await Bun.sleep(0);
    expect(closed).toBe(false);
    release.resolve();
    await closing;
  } finally {
    release.resolve();
    await (await opening).close();
  }
});

testProjectHome(
  "serves core requests while an extension imports and publishes it after loading",
  async ({ open, home, mode }) => {
    const initial = await open();
    const project = await initial.deps.projectService.create({ name: "Slow extension" });
    await initial.close();

    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const gate = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: async () => {
        entered.resolve();
        await release.promise;
        return new Response("ready");
      },
    });
    const source = createTestExtensionSource({
      root: home,
      extensionApiMode: mode,
      installName: "slow-extension",
      name: "slow-extension",
      displayName: "Slow extension",
    });
    writeFileSync(join(source, "extension.ts"), `await fetch(${JSON.stringify(gate.url.href)});\nexport default {};\n`);
    const opening = open();
    try {
      await entered.promise;
      const handle = await Promise.race([opening, Bun.sleep(1_000).then(() => null)]);
      expect(handle).not.toBeNull();
      expect((await handle!.app.request("/v1/projects/query")).status).toBe(200);
      expect(await handle!.deps.extensionService.listProjectExtensionInstances(project.id)).toHaveLength(0);

      release.resolve();
      let instances = await handle!.deps.extensionService.listProjectExtensionInstances(project.id);
      for (let attempt = 0; instances.length === 0 && attempt < 100; attempt++) {
        await Bun.sleep(10);
        instances = await handle!.deps.extensionService.listProjectExtensionInstances(project.id);
      }
      expect(instances).toHaveLength(1);
      expect(instances[0]?.installedSource.status).toBe("loaded");
    } finally {
      release.resolve();
      await (await opening).close();
      await gate.stop(true);
    }
  },
);
