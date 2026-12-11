import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Client } from "pg";
import {
  createAccountManager,
  createEnvironmentAccessVerifier,
  createManagerAuthentication,
  createManagerHandler,
  migrateAccountManager,
} from "pstdio-account-manager";
import { createRelayAssets } from "../assets/assets";
import { defaultRelayLimits, type RelayLimits } from "../limits";
import { migrateRelayStorage } from "../storage/database";
import { createSyncOwners } from "./owners";

type FixtureDatabase = { role: string; url: string; password: string };

const initializeTransportFixture = async ({
  admin,
  managerDatabase,
  relayDatabase,
  objects,
  bucket,
}: {
  admin: Client;
  managerDatabase: FixtureDatabase;
  relayDatabase: FixtureDatabase;
  objects: S3Client;
  bucket: string;
}) => {
  const started = performance.now();
  const phase = (name: string) =>
    console.log(JSON.stringify({ relayFixtureSetup: name, elapsedMs: Math.round(performance.now() - started) }));
  phase("start");
  await admin.connect();
  phase("admin connected");
  for (const target of [managerDatabase, relayDatabase]) {
    const name = target === managerDatabase ? "manager" : "relay";
    phase(`${name} role starting`);
    await admin.query(`CREATE ROLE "${target.role}" LOGIN PASSWORD '${target.password}'`);
    phase(`${name} database starting`);
    await admin.query(`CREATE DATABASE "${target.role}" OWNER "${target.role}"`);
    phase(`${name} permissions starting`);
    await admin.query(`REVOKE ALL ON DATABASE "${target.role}" FROM PUBLIC`);
    await admin.query(`GRANT CONNECT ON DATABASE "${target.role}" TO "${target.role}"`);
  }
  phase("manager migration starting");
  await migrateAccountManager(
    managerDatabase.url,
    new URL("../drizzle/", import.meta.resolve("pstdio-account-manager")).pathname,
  );
  phase("relay migration starting");
  await migrateRelayStorage(relayDatabase.url, new URL("../../drizzle/", import.meta.url).pathname);
  phase("bucket starting");
  await objects.send(new CreateBucketCommand({ Bucket: bucket }));
  phase("complete");
};

export const createTransportFixture = () => {
  const input = process.env.SYNC_TEST_DATABASE_URL;
  const endpoint = process.env.SYNC_TEST_OBJECT_ENDPOINT;
  if (!input || !endpoint) throw new Error("Run through the isolated relay transport fixture");
  const admin = new Client({ connectionString: input });
  const suffix = crypto.randomUUID().replaceAll("-", "");
  const database = (name: string) => {
    const role = `${name}_${suffix}`;
    const url = new URL(input);
    url.username = role;
    url.password = `${role}-test-only`;
    url.pathname = `/${role}`;
    return { role, url: url.href, password: url.password };
  };
  const managerDatabase = database("manager");
  const relayDatabase = database("relay");
  const bucket = `relay-transport-${crypto.randomUUID()}`;
  const s3 = {
    endpoint,
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: "conformance-access", secretAccessKey: "conformance-secret-only" },
  };
  const objects = new S3Client({ ...s3, maxAttempts: 1 });
  const initiateMultipart = (key: string) =>
    objects.send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: key }));
  return {
    relayDatabaseUrl: relayDatabase.url,
    managerDatabaseUrl: managerDatabase.url,
    putLegacyObject: (key: string, bytes: Uint8Array) =>
      objects.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes })),
    initiateMultipart,
    deferMultipartCreation() {
      const captured = Promise.withResolvers<string>();
      const proxy = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        async fetch(request) {
          const url = new URL(request.url);
          if (request.method === "POST" && url.searchParams.has("uploads")) {
            captured.resolve(decodeURIComponent(url.pathname.slice(bucket.length + 2)));
            return new Response("The initiating process lost the request", { status: 502 });
          }
          return fetch(`${endpoint}${url.pathname}${url.search}`, {
            method: request.method,
            headers: request.headers,
            body: request.body,
          });
        },
      });
      return {
        endpoint: proxy.url.href,
        async finish() {
          const key = await captured.promise;
          await initiateMultipart(key);
          return key;
        },
        close: () => proxy.stop(true),
      };
    },
    async objectKeys() {
      const objectsPage = await objects.send(new ListObjectsV2Command({ Bucket: bucket }));
      return (objectsPage.Contents ?? []).map(({ Key }) => Key!).sort();
    },
    // Temporary PS-1476 qualification; removed after retaining the raw observations.
    async objectStats() {
      let continuation: string | undefined;
      let count = 0;
      let bytes = 0;
      do {
        const page = await objects.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: continuation }));
        for (const entry of page.Contents ?? []) {
          count++;
          bytes += entry.Size ?? 0;
        }
        continuation = page.NextContinuationToken;
      } while (continuation);
      return { count, bytes };
    },
    async multipartKeys() {
      const uploads = await objects.send(new ListMultipartUploadsCommand({ Bucket: bucket }));
      return (uploads.Uploads ?? []).map(({ Key }) => Key!).sort();
    },
    initialize: () => initializeTransportFixture({ admin, managerDatabase, relayDatabase, objects, bucket }),
    async disconnectRelayListeners() {
      await admin.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND application_name = 'pstdio-relay-changes'",
        [relayDatabase.role],
      );
    },
    async blockRelayData() {
      const client = new Client({ connectionString: relayDatabase.url });
      await client.connect();
      await client.query("BEGIN");
      await client.query("LOCK relay_sync_documents IN ACCESS EXCLUSIVE MODE");
      return async () => {
        await client.query("ROLLBACK");
        await client.end();
      };
    },
    async waitForBlockedData(count = 1, signal?: AbortSignal) {
      while (true) {
        signal?.throwIfAborted();
        const result = await admin.query(
          "SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'",
          [relayDatabase.role],
        );
        if (result.rows[0].count >= count) return;
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    },
    async context(
      options: {
        workbenchId?: string;
        environmentId?: string;
        accessLifetimeSeconds?: number;
        limits?: RelayLimits;
        projectDeletionRelayToken?: string;
        objectEndpoint?: string;
        microsoft?: Parameters<typeof createManagerAuthentication>[0]["microsoft"];
      } = {},
    ) {
      const manager = createAccountManager(managerDatabase.url);
      const storage = options.objectEndpoint ? { ...s3, endpoint: options.objectEndpoint } : s3;
      const assets = createRelayAssets({ databaseUrl: relayDatabase.url, bucket, s3: storage });
      const sync = createSyncOwners({
        databaseUrl: relayDatabase.url,
        bucket,
        s3: storage,
        assets,
        limits: options.limits ?? defaultRelayLimits,
      });
      const auth = createManagerAuthentication({
        databaseUrl: managerDatabase.url,
        origin: "https://manager.fixture.test",
        audience: "https://relay.fixture.test",
        secret: "owned-transport-fixture-secret-0123456789",
        projectDeletionRelayToken: options.projectDeletionRelayToken,
        googleClientId: "owned-fixture-client",
        googleClientSecret: "owned-fixture-secret",
        microsoft: options.microsoft,
        sessionLifetimeSeconds: 120,
        sessionUpdateAgeSeconds: 60,
        accessLifetimeSeconds: options.accessLifetimeSeconds ?? 30,
      });
      const directory = await mkdtemp(join(tmpdir(), "relay-access-trust-"));
      const scope = {
        accountId: crypto.randomUUID(),
        workbenchId: options.workbenchId ?? crypto.randomUUID(),
        extensionId: "notes",
      };
      const environmentId = options.environmentId ?? crypto.randomUUID();
      const close = async () => {
        await Promise.all([sync.sync.close(), assets.close(), manager.close(), auth.close()]);
        await rm(directory, { recursive: true, force: true });
      };
      try {
        await manager.provision({
          requestId: "provision",
          accountId: scope.accountId,
          owner: { issuer: "https://accounts.google.com", subject: scope.accountId },
        });
        await manager.setFeature({ accountId: scope.accountId, feature: "relay", enabled: true });
        await manager.addWorkbench({ accountId: scope.accountId, workbenchId: scope.workbenchId });
        const device = await manager.registerDevice({
          accountId: scope.accountId,
          deviceId: environmentId,
          name: "Transport fixture",
          platform: "linux",
        });
        const access = await auth.renew(device.token, scope.workbenchId);
        const trust = {
          issuer: "https://manager.fixture.test",
          audience: "https://relay.fixture.test",
          jwks: await auth.jwks(),
        };
        const trustFile = join(directory, "trust.json");
        await writeFile(trustFile, JSON.stringify(trust));
        return {
          scope,
          environmentId,
          token: access.token,
          assets,
          ...sync,
          verifyAccess: createEnvironmentAccessVerifier(trust),
          managerOrigin: trust.issuer,
          managerHandler: createManagerHandler(auth, trust.issuer),
          renew: () => auth.renew(device.token, scope.workbenchId),
          issue: (token: string) => auth.renew(token, scope.workbenchId),
          manager,
          device,
          stopAuthority: () => auth.close(),
          serverEnv: {
            DATABASE_URL: relayDatabase.url,
            S3_ENDPOINT: endpoint,
            S3_BUCKET: bucket,
            S3_REGION: s3.region,
            S3_ACCESS_KEY_ID: s3.credentials.accessKeyId,
            S3_SECRET_ACCESS_KEY: s3.credentials.secretAccessKey,
            RELAY_ACCESS_TRUST_FILE: trustFile,
          },
          close,
        };
      } catch (error) {
        await close();
        throw error;
      }
    },
    async close() {
      objects.destroy();
      await admin.end();
    },
  };
};
