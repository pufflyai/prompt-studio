import { createTransportFixture, startRelay } from "pstdio-relay/testing";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createRecordsAssetTransport } from "./asset-relay";
import { rawAssetFixture } from "./raw-assets.fixture";

export const assetRelayFixture = () => {
  const fixture = createTransportFixture();
  const setupAssetRelay = async (privateSpace = false) => {
    const context = await fixture.context({ accessLifetimeSeconds: 300 });
    const server = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
    const owner = {
      projectId: context.scope.workbenchId,
      ownerId: "example.files",
      ...(privateSpace
        ? {
            space: {
              type: "private" as const,
              userId: JSON.stringify([context.managerOrigin, context.scope.accountId]),
            },
          }
        : {}),
    };
    const a = await rawAssetFixture(owner);
    const b = await rawAssetFixture(owner);
    const keys = [
      { generation: 1, secret: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url") },
    ];
    const space = await createSyncSpace({
      projectId: owner.projectId,
      spaceOwner: privateSpace ? context.scope.accountId : null,
      keys,
    });
    const providers: ReturnType<typeof createRecordsAssetTransport>[] = [];
    const provider = (local: typeof a, origin = server.url.origin, actualSpace = space) => {
      const result = createRecordsAssetTransport({
        space: actualSpace,
        origin,
        access: async () => ({ token: context.token, expiresAt: new Date(Date.now() + 300_000).toISOString() }),
        references: local.references,
        local: local.rawFor,
      });
      providers.push(result);
      return result;
    };
    return {
      context,
      server,
      space,
      keys,
      a,
      b,
      provider,
      async close() {
        await Promise.all(providers.map((entry) => entry.close()));
        await Promise.all([a.close(), b.close()]);
        await server.stop(true);
        await context.close();
      },
    };
  };

  return {
    initialize: fixture.initialize,
    close: fixture.close,
    setup: setupAssetRelay,
    objectKeys: fixture.objectKeys,
  };
};
