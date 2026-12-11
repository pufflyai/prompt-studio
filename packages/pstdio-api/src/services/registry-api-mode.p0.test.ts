import { expect, test } from "bun:test";
import { legacyExtensionApi, recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { registrySourceRef } from "pstdio-extensions/distribution";
import { createRegistryExtensionSource } from "./registry-extension-source";

test("registry upgrades choose the latest release for their selected app API and keep the other line unavailable", async () => {
  const requests: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      requests.push(new URL(request.url).pathname);
      return Response.json({
        versions: [
          { id: "alice.tool", version: "1.0.0", enginesPstdio: "^0.6.6", sha256: "a".repeat(64), withdrawn: false },
          { id: "alice.tool", version: "2.0.0", enginesPstdio: "^0.7.0", sha256: "b".repeat(64), withdrawn: false },
        ],
      });
    },
  });
  try {
    const source = {
      source_ref: registrySourceRef({ registry: server.url.origin, id: "alice.tool", version: "0.1.0" }),
      version: "0.1.0",
    };
    const install = async () => {
      throw new Error("This selection must not install a source");
    };
    const legacy = createRegistryExtensionSource({ release: null, extensionApiMode: legacyExtensionApi }, install);
    const records = createRegistryExtensionSource({ release: null, extensionApiMode: recordsExtensionApi }, install);
    expect((await legacy.upgradeTarget(source))?.release.version).toBe("1.0.0");
    expect((await records.upgradeTarget(source))?.release.version).toBe("2.0.0");
    expect(await legacy.canUpgrade({ ...source, version: "1.0.0" })).toBe(false);
    expect(await records.canUpgrade({ ...source, version: "1.0.0" })).toBe(true);
    expect(requests).toEqual(Array(4).fill("/api/alice/tool/versions"));
  } finally {
    await server.stop();
  }
});
