import { join } from "node:path";
import { createTransportFixture, startRelay } from "pst-relay/testing";
import { runTestCommand } from "../scripts/run-test-command";
import { writeCertificate } from "./packaged-cloud-device.fixture";
import { createPackagedSyncIdentity } from "./packaged-sync-identity.fixture";

const isolatedTransport = async (root: string) => {
  const project = `pst-switch-${crypto.randomUUID()}`;
  const file = join(root, "compose.json");
  const compose = async (...args: string[]) => {
    const result = await runTestCommand("docker", ["compose", "-p", project, "-f", file, ...args], { cwd: root });
    return result.stdout.trim();
  };
  const subnet = process.env.SYNC_TEST_SUBNET;
  await Bun.write(
    file,
    JSON.stringify({
      networks: subnet ? { default: { ipam: { config: [{ subnet }] } } } : undefined,
      services: {
        database: {
          image: "postgres:16-alpine",
          ports: ["127.0.0.1::5432"],
          environment: { POSTGRES_DB: "conformance", POSTGRES_USER: "test", POSTGRES_PASSWORD: "isolated-test-only" },
          healthcheck: {
            test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "test", "-d", "conformance"],
            interval: "1s",
            timeout: "1s",
            retries: 20,
          },
        },
        objects: {
          image: "rustfs/rustfs:1.0.1",
          command: ["/data"],
          ports: ["127.0.0.1::9000"],
          environment: {
            RUSTFS_ACCESS_KEY: "conformance-access",
            RUSTFS_SECRET_KEY: "conformance-secret-only",
            RUSTFS_CONSOLE_ENABLE: "false",
          },
        },
      },
    }),
  );
  const down = () => compose("down", "--volumes");
  try {
    await compose("up", "-d", "--wait");
    const database = await compose("port", "database", "5432");
    const objects = await compose("port", "objects", "9000");
    const fixture = createTransportFixture({
      databaseUrl: `postgres://test:isolated-test-only@${database}/conformance`,
      objectEndpoint: `http://${objects}`,
    });
    return { fixture, down };
  } catch (error) {
    await down();
    throw error;
  }
};

// Only browser identity exchange is local. The real manager issues device grants,
// keys and signed access tokens. The relay checks those tokens on both protocols.
export const startCutoverCloud = async (root: string) => {
  const { key, cert } = writeCertificate(root);
  const tls = { key: Bun.file(key), cert: Bun.file(cert) };
  const { fixture, down } = await isolatedTransport(root);
  const close = new AsyncDisposableStack();
  close.defer(async () => {
    await down();
  });
  close.defer(fixture.close);
  const stop = () => close.disposeAsync();
  try {
    await fixture.initialize();
    const context = await fixture.context({ accessLifetimeSeconds: 300 });
    close.defer(context.close);
    const open = (port: number) => startRelay({ hostname: "127.0.0.1", port, tls }, context);
    let relay = open(0);
    const port = relay.port!;
    close.defer(() => relay.stop(true));
    const identity = createPackagedSyncIdentity();
    const { accountId } = context.scope;
    const manager = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      tls,
      async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/v1/device-login") {
          const { deviceId, name, platform } = (await request.json()) as {
            deviceId: string;
            name: string;
            platform: string;
          };
          const { token } = await context.manager.registerDevice({ accountId, deviceId, name, platform });
          return Response.json({ accountId, deviceId, token, relayOrigin: relay.url.origin });
        }
        if (url.pathname.startsWith("/api/auth/") || url.pathname === "/v1/native-login")
          return (await identity.request(request, url.pathname, url.origin)) ?? new Response(null, { status: 404 });
        return context.managerHandler(request);
      },
    });
    close.defer(() => manager.stop(true));
    return {
      cert,
      accountId,
      origin: manager.url.origin,
      stop,
      disconnect: () => relay.stop(true),
      reconnect: () => {
        relay = open(port);
      },
    };
  } catch (e) {
    await stop();
    throw e;
  }
};
