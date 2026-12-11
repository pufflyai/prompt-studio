// Temporary CLI for packages/pstdio-records-sync/scripts; run from repo root. Outside discovery/catalogs; no perf assertions, forced snapshots, or future-clock cleanup.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { cpus, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Client } from "pg";
import { openStore, Replica, type Schema } from "pstdio-records";
import { createTransportFixture, startRelay } from "pstdio-relay/testing";
import { createSyncSpace } from "pstdio-sync/encryption";
import { RelayTransport } from "../src/relay-transport";

const root = resolve(import.meta.dir, "../../..");
const { S3Client, ListObjectsV2Command } = createRequire(join(root, "services/relay/package.json"))(
  "@aws-sdk/client-s3",
);
const kinds: Schema = {
  "test/ticket": {
    indexes: [["status", "updatedAt"], ["assignee", "updatedAt"], ["project", "pos"], ["updatedAt"]],
    text: ["/body"],
    refs: "links",
  },
};
const fixture = createTransportFixture();
const devices: { replica: Replica; link: RelayTransport }[] = [];
const observations: Record<string, unknown>[] = [];
const publications: { afterEdits: number; through: number; published: boolean }[] = [];
const errors: string[] = [];
const cleanupErrors: string[] = [];
const controller = new AbortController();
const signal = controller.signal;
let context: Awaited<ReturnType<typeof fixture.context>> | undefined;
let server: ReturnType<typeof startRelay> | undefined;
let database: Client | undefined;
type ObjectPage = {
  Contents?: { Key?: string; Size?: number }[];
  NextContinuationToken?: string;
  IsTruncated?: boolean;
};
let objects:
  | { send(command: unknown, options: { abortSignal: AbortSignal }): Promise<ObjectPage>; destroy(): void }
  | undefined;
let bucket: string | undefined;
let directory: string | undefined;
let projectKey: string | undefined;
let documentId: string | undefined;
let scenarioTimer: ReturnType<typeof setTimeout> | undefined;
let phase = "fixture-setup";
let peakPhysicalBytes = 0;
let lastPublication = 0;
const started = performance.now();
const text = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));
const stop = () => controller.abort(new Error("Diagnostic interrupted"));
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
const result: Record<string, unknown> = {
  qualification: "Temporary storage observations; no new numeric gate or assertion",
  reference: "sync-lab/test/bug-classes.test.ts class 5; src/testing/cluster.ts settle; Replica default fold threshold",
  githubRunId: process.env.GITHUB_RUN_ID ?? null,
  githubJob: process.env.GITHUB_JOB ?? null,
  sourceRevision: Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim(),
  scriptSha256: new Bun.CryptoHasher("sha256").update(readFileSync(import.meta.path)).digest("hex"),
  sourceHashes: [
    "packages/pstdio-records-sync/src/relay-transport.ts",
    "packages/pstdio-records/src/engine/replica.ts",
  ].map((path) => ({
    path,
    sha256: new Bun.CryptoHasher("sha256").update(readFileSync(join(root, path))).digest("hex"),
  })),
  runtime: {
    bun: Bun.version,
    sqlite: process.versions.sqlite,
    platform: process.platform,
    arch: process.arch,
    cpu: cpus()[0]?.model,
    cpus: cpus().length,
  },
  workload: {
    devices: 2,
    records: 500,
    initialGroups: 5,
    recordsPerInitialGroup: 100,
    edits: 20000,
    settleEvery: 1000,
    initialFields: ["title", "status", "updatedAt"],
    editFields: ["priority", "updatedAt"],
    indexes: kinds["test/ticket"]!.indexes,
    foldThreshold: 1000,
    foldThresholdMethod:
      "Replica default; no override. Maintained owning A/B uses stricter fixture100 and is separate.",
    compactionThresholdAcceptedWireUpdates: 200,
    forcedPublicationEvery1000: false,
    scenarioAllowanceMs: 120000,
    scenarioAllowanceMethod:
      "Cooperative abort, including object requests. An in-flight PG query cannot be interrupted; no final complete marker means unqualified. The workflow retains its outer stop.",
  },
  sampling:
    "After settled initial500, after each1000edits, and final after300ms; paginated ListObjectsV2 of the entire unique fixture bucket, plus PG ciphertext metadata. Peak is the maximum sampled completed-object bytes, not a continuous transient-upload peak.",
  differences: [
    "Owner-qualified kind; real production relay/object storage; production grace retained rather than prototype zero grace.",
    "The 088 diagnostic forced a snapshot every1000edits; its physical observations remain a separate stress variant.",
  ],
};

// Match the reference: poll online + pending0 + equal stream sequence. Do not wake/reconnect to settle.
const settle = async () => {
  for (;;) {
    signal.throwIfAborted();
    if (
      devices.every(({ replica }) => replica.online && replica.pendingCount() === 0) &&
      new Set(devices.map(({ replica }) => replica.meta().appliedSeq)).size === 1
    )
      return;
    await Bun.sleep(5);
  }
};
const physical = async () => {
  let continuation: string | undefined;
  let count = 0;
  let bytes = 0;
  const pages: { page: number; count: number; bytes: number; truncated: boolean; hasNext: boolean }[] = [];
  const entries: { key: string; bytes: number }[] = [];
  do {
    signal.throwIfAborted();
    const page = await objects!.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: continuation }), {
      abortSignal: signal,
    });
    const listed = (page.Contents ?? []).map((entry: { Key?: string; Size?: number }) => {
      if (
        typeof entry.Key !== "string" ||
        !entry.Key.length ||
        typeof entry.Size !== "number" ||
        !Number.isSafeInteger(entry.Size) ||
        entry.Size < 0
      )
        throw new Error("Object listing returned an invalid key or byte size");
      return { key: entry.Key, bytes: entry.Size };
    });
    const pageBytes = listed.reduce((sum: number, entry: { bytes: number }) => sum + entry.bytes, 0);
    count += listed.length;
    bytes += pageBytes;
    entries.push(...listed);
    pages.push({
      page: pages.length + 1,
      count: listed.length,
      bytes: pageBytes,
      truncated: page.IsTruncated === true,
      hasNext: !!page.NextContinuationToken,
    });
    if (page.IsTruncated && !page.NextContinuationToken)
      throw new Error("Truncated object listing omitted continuation");
    if (page.NextContinuationToken && page.NextContinuationToken === continuation)
      throw new Error("Object listing continuation did not advance");
    continuation = page.NextContinuationToken;
  } while (continuation);
  return { count, bytes, pages, entries };
};
const observe = async (label: string, authoredEdits: number) => {
  signal.throwIfAborted();
  const metadata = await database!.query(
    [
      "SELECT",
      '(SELECT count(*)::int FROM relay_sync_updates WHERE "projectKey"=$1 AND "documentId"=$2) AS updates,',
      '(SELECT coalesce(sum("byteLength"),0)::text FROM relay_sync_updates WHERE "projectKey"=$1 AND "documentId"=$2) AS "updateBytes",',
      '(SELECT count(*)::int FROM relay_sync_states WHERE "projectKey"=$1 AND "documentId"=$2) AS states,',
      '(SELECT coalesce(sum("byteLength"),0)::text FROM relay_sync_states WHERE "projectKey"=$1 AND "documentId"=$2) AS "stateBytes",',
      '(SELECT count(*)::int FROM relay_sync_blobs WHERE "projectKey"=$1) AS blobs,',
      '(SELECT coalesce(sum("byteLength"),0)::text FROM relay_sync_blobs WHERE "projectKey"=$1) AS "blobBytes"',
    ].join("\n"),
    [projectKey, documentId],
  );
  const local = devices.map(({ replica }) => {
    replica.store.checkpoint();
    const folder = dirname(replica.store.path);
    return {
      databaseBytes: statSync(replica.store.path).size,
      allocatedBytes: readdirSync(folder).reduce((sum, name) => sum + statSync(join(folder, name)).blocks * 512, 0),
      records: replica.store.count(),
      pending: replica.pendingCount(),
      online: replica.online,
      appliedSeq: replica.meta().appliedSeq,
      counter: replica.meta().counter,
      quarantined: replica.meta().quarantined,
    };
  });
  const row = metadata.rows[0]!;
  const physicalObjects = await physical();
  peakPhysicalBytes = Math.max(peakPhysicalBytes, physicalObjects.bytes);
  const observation = {
    label,
    authoredEdits,
    elapsedMs: performance.now() - started,
    local,
    updates: Number(row.updates),
    updateBytes: Number(row.updateBytes),
    states: Number(row.states),
    stateBytes: Number(row.stateBytes),
    blobs: Number(row.blobs),
    blobBytes: Number(row.blobBytes),
    recordedCiphertextBytes: Number(row.updateBytes) + Number(row.stateBytes) + Number(row.blobBytes),
    physicalObjects,
  };
  observations.push(observation);
  console.log(JSON.stringify({ referenceHistoryObservation: observation }));
  return observation;
};
try {
  await fixture.initialize();
  scenarioTimer = setTimeout(() => controller.abort(new Error("Original120000ms scenario allowance expired")), 120000);
  phase = "open-owned-relay";
  context = await fixture.context({ accessLifetimeSeconds: 300 });
  server = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  directory = await mkdtemp(join(tmpdir(), "ps1476-reference-history-"));
  const space = await createSyncSpace({
    projectId: context.scope.workbenchId,
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url") }],
  });
  documentId = await space.documentId("records-v2");
  bucket = context.serverEnv.S3_BUCKET;
  objects = new S3Client({
    endpoint: process.env.SYNC_TEST_OBJECT_ENDPOINT,
    region: "us-east-1",
    forcePathStyle: true,
    maxAttempts: 1,
    credentials: { accessKeyId: "conformance-access", secretAccessKey: "conformance-secret-only" },
  });
  database = new Client({ connectionString: fixture.relayDatabaseUrl });
  await database.connect();
  for (let index = 0; index < 2; index++) {
    signal.throwIfAborted();
    const id = crypto.randomUUID();
    const identity = await context.manager.registerDevice({
      accountId: context.scope.accountId,
      deviceId: id,
      name: "Reference history diagnostic",
      platform: "linux",
    });
    const access = await context.issue(identity.token);
    const store = openStore({ dir: join(directory, id), schema: kinds });
    const replica = new Replica({ store, device: id, schema: kinds });
    const link = new RelayTransport(replica, {
      origin: server.url.origin,
      space,
      access: async () => access,
      compact: false,
      signal,
      onError: (error) => {
        if (error) errors.push(text(error));
      },
    });
    devices.push({ replica, link });
    await link.connect();
  }
  const source = devices[0]!;
  const ids = Array.from({ length: 500 }, (_, index) => `t_${index}`);
  phase = "seed500";
  for (let index = 0; index < 500; index += 100)
    source.replica.save(
      ids
        .slice(index, index + 100)
        .map((id) => ({ id, kind: "test/ticket", set: { "/title": id, "/status": "todo", "/updatedAt": 0 } })),
    );
  await settle();
  const project = await database.query<{ projectKey: string }>(
    'SELECT "projectKey" FROM relay_sync_projects WHERE "accountId"=$1',
    [context.scope.accountId],
  );
  projectKey = project.rows[0]?.projectKey;
  if (!projectKey) throw new Error("The seeded relay project was not recorded");
  const before = await observe("initial500", 0);
  for (let index = 0; index < 20000; index++) {
    signal.throwIfAborted();
    phase = `edits-${index + 1}`;
    source.replica.save([
      { id: ids[index % 500]!, kind: "test/ticket", set: { "/priority": index, "/updatedAt": index } },
    ]);
    if (index % 1000 === 999) {
      await settle();
      // The reference hint counts accepted wire updates, not authored saves.
      if (source.replica.meta().appliedSeq - lastPublication >= 200) {
        const published = await source.link.buildLatestState();
        const through = source.replica.meta().manifestUpTo;
        publications.push({ afterEdits: index + 1, through, published });
        if (published) lastPublication = through;
      }
      await observe(`after-${index + 1}`, index + 1);
    }
  }
  await settle();
  await Bun.sleep(300);
  signal.throwIfAborted();
  const after = await observe("final20000", 20000);
  const values = devices.map(({ replica }) => ids.map((id) => replica.store.get(id)?.val));
  result.finalValuesMatch = JSON.stringify(values[0]) === JSON.stringify(values[1]);
  result.finalValuesExpected = values.every((rows) =>
    rows.every((value, index) => value?.priority === 19500 + index && value.updatedAt === 19500 + index),
  );
  result.finalState = devices.map(({ replica }) => ({
    online: replica.online,
    pending: replica.pendingCount(),
    sequence: replica.meta().appliedSeq,
    quarantined: replica.meta().quarantined,
  }));
  result.referenceObservations = {
    localDatabaseGrowth: after.local[0]!.databaseBytes / before.local[0]!.databaseBytes,
    retainedTailUpdates: after.updates,
    peakSampledPhysicalBytes: peakPhysicalBytes,
    originalReferenceLimits: {
      localGrowthExclusive: 2.5,
      tailUpdatesExclusive: 400,
      retainedPhysicalBytesExclusive: 5000000,
    },
  };
  result.compaction = {
    acceptedWireUpdates: source.replica.meta().appliedSeq,
    threshold: 200,
    publications,
    thresholdExposed: source.replica.meta().appliedSeq >= 200,
    coverage: publications.some((entry) => entry.published)
      ? "published at the reference wire threshold"
      : "No state publication exercised; no page/manifest retention qualification inferred",
  };
  result.productionGracePeriodMs = context.limits.gracePeriodMs;
  phase = "complete";
  if (result.finalValuesMatch !== true || result.finalValuesExpected !== true || errors.length) process.exitCode = 1;
} catch (error) {
  result.failure = text(error);
  result.failurePhase = phase;
  process.exitCode = 1;
} finally {
  clearTimeout(scenarioTimer);
  controller.abort();
  const clean = async (name: string, work: () => unknown) => {
    try {
      await work();
    } catch (error) {
      cleanupErrors.push(`${name}: ${text(error)}`);
    }
  };
  await Promise.all(devices.map(({ link }, index) => clean(`link-${index}`, () => link.disconnect())));
  for (const [index, { replica }] of devices.entries()) await clean(`store-${index}`, () => replica.store.close());
  if (server) await clean("relay-server", () => server!.stop(true));
  if (context) await clean("relay-context", () => context!.close());
  if (database) await clean("metadata-client", () => database!.end());
  if (objects) await clean("s3-client", () => objects!.destroy());
  await clean("fixture", () => fixture.close());
  if (directory) await clean("temporary-directory", () => rm(directory!, { recursive: true, force: true }));
  process.removeListener("SIGINT", stop);
  process.removeListener("SIGTERM", stop);
  result.errors = errors;
  result.cleanupErrors = cleanupErrors;
  result.observations = observations;
  result.elapsedMs = performance.now() - started;
  result.completedPhase = phase;
  console.log(`REFERENCE_HISTORY_DIAGNOSTIC ${JSON.stringify(result)}`);
  if (cleanupErrors.length) process.exitCode = 1;
}
