// Temporary exact class-5 qualification, outside discovery and performance gates.
import { readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { Client } from "pg";
import { openCluster, recordsFixture, schema } from "../src/relay.fixture";

schema["test/ticket"].indexes = [["status", "updatedAt"], ["assignee", "updatedAt"], ["project", "pos"], ["updatedAt"]];
const fixture = recordsFixture();
let cluster: Awaited<ReturnType<typeof openCluster>> | undefined;
let database: Client | undefined;
const observations: unknown[] = [];
const started = performance.now();
const result: Record<string, unknown> = {
  reference: "sync-lab/test/bug-classes.test.ts class 5; 500 initial records and 20000 priority/updatedAt edits",
  adaptation: "qualified kind; production relay grace retained, plus an explicit post-grace maintenance observation",
  sourceRevision: Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim(),
  runtime: { bun: Bun.version, sqlite: process.versions.sqlite, platform: process.platform, arch: process.arch },
};
const observe = async (label: string) => {
  const project = await database!.query<{ projectKey: string }>(
    'SELECT "projectKey" FROM relay_sync_projects WHERE "accountId" = $1',
    [cluster!.context.scope.accountId],
  );
  const projectKey = project.rows[0]!.projectKey;
  const documentId = await cluster!.space.documentId("records-v2");
  const metadata = await database!.query(
    `SELECT
      (SELECT count(*)::int FROM relay_sync_updates WHERE "projectKey"=$1 AND "documentId"=$2) AS updates,
      (SELECT coalesce(sum("byteLength"),0)::text FROM relay_sync_updates WHERE "projectKey"=$1 AND "documentId"=$2) AS "updateBytes",
      (SELECT count(*)::int FROM relay_sync_states WHERE "projectKey"=$1 AND "documentId"=$2) AS states,
      (SELECT coalesce(sum("byteLength"),0)::text FROM relay_sync_states WHERE "projectKey"=$1 AND "documentId"=$2) AS "stateBytes",
      (SELECT count(*)::int FROM relay_sync_blobs WHERE "projectKey"=$1) AS blobs,
      (SELECT coalesce(sum("byteLength"),0)::text FROM relay_sync_blobs WHERE "projectKey"=$1) AS "blobBytes"`,
    [projectKey, documentId],
  );
  const local = cluster!.devices.map(({ replica }) => {
    replica.store.checkpoint();
    const root = dirname(replica.store.path);
    return {
      databaseBytes: statSync(replica.store.path).size,
      allocatedBytes: readdirSync(root).reduce((sum, name) => sum + statSync(join(root, name)).blocks * 512, 0),
      records: replica.store.count(),
      pending: replica.pendingCount(),
    };
  });
  const row = metadata.rows[0]!;
  const observation = {
    label,
    elapsedMs: performance.now() - started,
    local,
    updates: Number(row.updates),
    updateBytes: Number(row.updateBytes),
    states: Number(row.states),
    stateBytes: Number(row.stateBytes),
    blobs: Number(row.blobs),
    blobBytes: Number(row.blobBytes),
    totalRetainedBytes: Number(row.updateBytes) + Number(row.stateBytes) + Number(row.blobBytes),
    physicalObjects: await fixture.objectStats(),
  };
  observations.push(observation);
  console.log(JSON.stringify({ historyObservation: observation }));
  return observation;
};

try {
  await fixture.initialize();
  cluster = await openCluster(fixture, 2);
  database = new Client({ connectionString: fixture.relayDatabaseUrl });
  await database.connect();
  const source = cluster.devices[0]!;
  const ids = Array.from({ length: 500 }, (_, index) => `t_${index}`);
  for (let index = 0; index < 500; index += 100)
    source.replica.save(
      ids.slice(index, index + 100).map((id) => ({
        id,
        kind: "test/ticket",
        set: { "/title": id, "/status": "todo", "/updatedAt": 0 },
      })),
    );
  await cluster.settle();
  const before = await observe("initial-500-records");
  let peakPhysicalBytes = before.physicalObjects.bytes;
  for (let index = 0; index < 20000; index++) {
    source.replica.save([
      { id: ids[index % 500]!, kind: "test/ticket", set: { "/priority": index, "/updatedAt": index } },
    ]);
    if (index % 1000 === 999) {
      await cluster.settle();
      // Exercise published latest-state retirement while keeping the real grace policy.
      await source.link.buildLatestState();
      const current = await observe(`after-${index + 1}-edits`);
      peakPhysicalBytes = Math.max(peakPhysicalBytes, current.physicalObjects.bytes);
    }
  }
  await cluster.settle();
  await Bun.sleep(300);
  const after = await observe("after-20000-edits");
  result.referenceObservations = {
    localDatabaseGrowth: after.local[0]!.databaseBytes / before.local[0]!.databaseBytes,
    retainedTailUpdates: after.updates,
    peakPhysicalBytes,
    originalLimits: { localGrowthExclusive: 2.5, tailUpdatesExclusive: 400, peakRetainedBytesExclusive: 5000000 },
  };
  result.gracePeriodMs = cluster.context.limits.gracePeriodMs;
  await cluster.context.sync.cleanup(new Date(Date.now() + cluster.context.limits.gracePeriodMs + 1000));
  const swept = await observe("after-production-grace-maintenance");
  result.postGracePhysicalObjectKeys = await fixture.objectKeys();
  result.postGraceMetadata = swept;
  const values = cluster.devices.map(({ replica }) => ids.map((id) => replica.store.get(id)?.val));
  result.finalValuesMatch = JSON.stringify(values[0]) === JSON.stringify(values[1]);
  result.finalValuesExpected = values.every((rows) =>
    rows.every((value, index) => value?.priority === 19500 + index && value.updatedAt === 19500 + index),
  );
  result.errors = cluster.errors.map(String);
} catch (error) {
  result.failure = String(error);
  process.exitCode = 1;
} finally {
  await database?.end();
  await cluster?.close();
  await fixture.close();
  result.observations = observations;
  result.elapsedMs = performance.now() - started;
  console.log(`HISTORY_DIAGNOSTIC ${JSON.stringify(result)}`);
}
